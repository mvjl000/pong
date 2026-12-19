import { ReconnectingSocket, Store } from '@tiltball/client';
import { CONTROLLER_INPUT, type ControllerSettings, DEFAULT_CONTROLLER_SETTINGS, NETWORK, PLAYERS } from '@tiltball/config';
import type { ActionName, ErrorCode, PlayerId, ServerMessage, StateMessage } from '@tiltball/protocol';
import { paddleAngle } from '../input/tiltMath.ts';
import { TiltSensor } from '../input/TiltSensor.ts';
import { loadSettings, saveSettings } from './settings.ts';

const DEG = Math.PI / 180;
/** Beyond this much unsent data, skip updates: the next one carries the same information. */
const MAX_BACKLOG_BYTES = 1000;
const RETRY_JOIN_MS = 3000;

export type Connection = 'connecting' | 'joined' | 'reconnecting';
export type TiltStatus = 'off' | 'requesting' | 'on' | 'denied' | 'unavailable';

export interface ControllerSnapshot {
  connection: Connection;
  error: ErrorCode | 'no-session' | null;
  hostConnected: boolean;
  /** The seat this phone was given. */
  player: PlayerId;
  tilt: TiltStatus;
  /** The player chose to turn the paddle by touch instead of tilting. */
  touchOnly: boolean;
  calibrated: boolean;
  settings: ControllerSettings;
  game: StateMessage | null;
  /** When `game` arrived, for counting down locally between updates. */
  gameAt: number;
}

/** Everything the phone does, apart from drawing: connection, sensors and input sending. */
export class Controller {
  readonly store = new Store<ControllerSnapshot>({
    connection: 'connecting',
    error: null,
    hostConnected: false,
    player: PLAYERS[0]!.id,
    tilt: 'off',
    touchOnly: false,
    calibrated: false,
    settings: loadSettings(),
    game: null,
    gameAt: 0,
  });
  readonly #session = new URLSearchParams(location.search).get('s');
  readonly #sensor = new TiltSensor(() => this.#inputChanged());
  #socket: ReconnectingSocket | null = null;
  #stream = 0;
  #sequence = 0;
  #x = 0;
  #y = 0;
  /** Paddle angle in degrees when turning by touch. */
  #touchAngle = 0;
  #lastSent = 0;
  #dirty = false;
  #suspended = false;
  /** Last angle sent, held while suspended. */
  #heldAngle = 0;

  constructor() {
    if (!this.#session) {
      this.store.set({ error: 'no-session' });
      return;
    }
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    this.#socket = new ReconnectingSocket(`${scheme}://${location.host}${NETWORK.socketPath}`, NETWORK, {
      onOpen: () => this.#join(),
      onMessage: (message) => this.#receive(message),
      onClose: () => {
        if (this.store.get().connection === 'joined') this.store.set({ connection: 'reconnecting' });
      },
    });
    if (!TiltSensor.needsPermission) void this.enableTilt();

    setInterval(() => {
      if (performance.now() - this.#lastSent >= CONTROLLER_INPUT.heartbeatMs) this.#sendInput();
    }, CONTROLLER_INPUT.heartbeatMs / 3);
    const flush = () => {
      requestAnimationFrame(flush);
      if (this.#dirty) this.#inputChanged();
    };
    flush();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.act('pause');
    });
  }

  /** Current paddle angle in radians, clockwise positive. */
  get angle(): number {
    const { settings, calibrated, touchOnly } = this.store.get();
    if (touchOnly) return this.#touchAngle * DEG;
    if (!calibrated) return 0;
    return paddleAngle(this.#sensor.elevation, {
      deadZone: CONTROLLER_INPUT.deadZone,
      sensitivity: settings.tiltSensitivity,
      maxAngle: settings.maxAngle,
    });
  }

  /** Tilt relative to the horizon in radians, for showing that the sensor works. */
  get rawTilt(): number {
    return -this.#sensor.elevation * DEG;
  }

  // ---- Setup ---------------------------------------------------------------

  /** Must be called from a tap on iOS. */
  async enableTilt(): Promise<void> {
    this.store.set({ tilt: 'requesting' });
    const access = await this.#sensor.enable();
    this.store.set({ tilt: access === 'granted' ? 'on' : access, touchOnly: false });
  }

  useTouchOnly(): void {
    this.#touchAngle = 0;
    this.store.set({ touchOnly: true, calibrated: true });
    this.#sendCalibration();
  }

  /** Makes the phone's current position (or the touch angle) level. */
  calibrate(): void {
    if (this.store.get().touchOnly) this.#touchAngle = 0;
    else this.#sensor.calibrate();
    this.store.set({ calibrated: true });
    this.#sendCalibration();
    this.#inputChanged();
  }

  changeSettings(changes: Partial<ControllerSettings>): void {
    const settings = { ...this.store.get().settings, ...changes };
    this.store.set({ settings });
    saveSettings(settings);
  }

  resetSettings(): void {
    this.changeSettings(DEFAULT_CONTROLLER_SETTINGS);
  }

  // ---- Input ---------------------------------------------------------------

  /** Finger movement on the left pad, in CSS pixels. */
  move(dx: number, dy: number): void {
    const { moveSensitivity } = this.store.get().settings;
    this.#x += dx * moveSensitivity;
    this.#y += dy * moveSensitivity;
    this.#inputChanged();
  }

  /** Finger movement on the right pad, which turns the paddle when tilt is not in use. */
  turn(dx: number): void {
    const { touchOnly, settings } = this.store.get();
    if (!touchOnly) return;
    const angle = this.#touchAngle + dx * CONTROLLER_INPUT.fallbackDegreesPerPx;
    this.#touchAngle = Math.max(-settings.maxAngle, Math.min(settings.maxAngle, angle));
    this.#inputChanged();
  }

  act(name: ActionName): void {
    this.#socket?.send({ t: 'action', name });
  }

  /** While the phone is upright the paddle holds still and the game pauses. */
  setSuspended(suspended: boolean): void {
    if (suspended && !this.#suspended) this.act('pause');
    this.#suspended = suspended;
  }

  #inputChanged(): void {
    if (this.#suspended) return;
    this.#dirty = true;
    if (performance.now() - this.#lastSent >= CONTROLLER_INPUT.minSendIntervalMs) this.#sendInput();
  }

  #sendInput(): void {
    const socket = this.#socket;
    if (!socket || this.store.get().connection !== 'joined' || socket.backlog > MAX_BACKLOG_BYTES) return;
    if (document.hidden) return;
    if (!this.#suspended) this.#heldAngle = this.angle;
    this.#dirty = false;
    this.#lastSent = performance.now();
    socket.send({
      t: 'input',
      e: this.#stream,
      s: ++this.#sequence,
      x: Math.round(this.#x * 10) / 10,
      y: Math.round(this.#y * 10) / 10,
      a: Math.round(this.#heldAngle * 1e4) / 1e4,
    });
  }

  // ---- Connection ----------------------------------------------------------

  get #tokenKey(): string {
    return `tiltball-token-${this.#session}`;
  }

  /** Asks for a place in the game; also used to try again after being refused. */
  join(): void {
    this.#join();
  }

  #join(): void {
    let token: string | null = null;
    try {
      token = localStorage.getItem(this.#tokenKey);
    } catch {
      // Without storage the phone simply joins as a new one.
    }
    this.#socket?.send({ t: 'controller.hello', session: this.#session!, token: token ?? undefined });
  }

  #receive(message: ServerMessage): void {
    switch (message.t) {
      case 'controller.welcome':
        try {
          localStorage.setItem(this.#tokenKey, message.token);
        } catch {
          // See #join.
        }
        // A new stream tells the host not to read our restarted totals as movement.
        this.#stream = Math.floor(Math.random() * 2 ** 31);
        this.#sequence = 0;
        this.#x = this.#y = 0;
        this.store.set({ connection: 'joined', error: null, hostConnected: message.host, player: message.player });
        this.#sendCalibration();
        break;
      case 'host.presence':
        this.store.set({ hostConnected: message.connected });
        if (message.connected) this.#sendCalibration();
        break;
      case 'state':
        this.store.set({ game: message, gameAt: performance.now() });
        break;
      case 'error':
        this.store.set({ error: message.code });
        if (message.code === 'replaced') this.#socket?.stop();
        // The desktop may just be reloading.
        if (message.code === 'session-not-found') setTimeout(() => this.#join(), RETRY_JOIN_MS);
        break;
    }
  }

  #sendCalibration(): void {
    const { calibrated, touchOnly, connection } = this.store.get();
    if (connection === 'joined') this.#socket?.send({ t: 'calibration', ready: calibrated, tilt: !touchOnly });
  }
}
