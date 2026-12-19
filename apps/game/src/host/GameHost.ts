import { ReconnectingSocket, Store } from '@tiltball/client';
import { NETWORK } from '@tiltball/config';
import { GameEngine, type PauseReason, type Phase, type PlayerId } from '@tiltball/game-engine';
import type { ActionName, PlayerMessage, ServerMessage, StateMessage } from '@tiltball/protocol';
import { MouseInput } from '../input/MouseInput.ts';
import { RemoteInput } from '../input/RemoteInput.ts';
import { Renderer } from '../render/Renderer.ts';

export interface Pairing {
  controllerUrl: string;
  certificateUrl: string | null;
  secure: boolean;
}

export type PhoneStatus = 'absent' | 'calibrating' | 'ready' | 'lost';

/** What React needs to know. Updated about ten times a second, never per physics step. */
export interface HostSnapshot {
  online: boolean;
  serverFull: boolean;
  /** Another tab has taken over this session. */
  replaced: boolean;
  pairing: Pairing | null;
  phone: PhoneStatus;
  /** Whether the phone turns the paddle by tilting, or by the touch fallback. */
  tilt: boolean;
  controls: 'phone' | 'mouse';
  phase: Phase;
  pauseReason: PauseReason | null;
  countdown: number;
  timeMs: number;
}

const PLAYER: PlayerId = 'p1';
const STORAGE_KEY = 'tiltball-session';
/** Longest stretch of real time simulated in one frame; beyond it the game slows down. */
const MAX_FRAME_SECONDS = 0.1;
const UI_INTERVAL_MS = 100;
/** Ignores restarts right after losing, when the player may still be tapping away. */
const RESTART_GUARD_MS = 700;

/** Runs the authoritative game: connects engine, renderer, network and input. */
export class GameHost {
  readonly engine = new GameEngine();
  readonly store = new Store<HostSnapshot>({
    online: false,
    serverFull: false,
    replaced: false,
    pairing: null,
    phone: 'absent',
    tilt: true,
    controls: 'phone',
    phase: 'waiting',
    pauseReason: null,
    countdown: 0,
    timeMs: 0,
  });
  readonly #renderer = new Renderer(this.engine);
  readonly #socket: ReconnectingSocket;
  readonly #input = new RemoteInput();
  #mouse: MouseInput | null = null;
  #phoneConnected = false;
  #phoneCalibrated = false;
  #lastPhoneMessage = 0;
  #lastFrame = performance.now();
  #accumulator = 0;
  #lastUiUpdate = 0;
  #lastStateSent = 0;
  #gameOverAt = 0;

  constructor() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    this.#socket = new ReconnectingSocket(`${scheme}://${location.host}${NETWORK.socketPath}`, NETWORK, {
      onOpen: () => this.#socket.send({ t: 'host.hello', ...readSavedSession() }),
      onMessage: (message) => this.#receive(message),
      onClose: () => {
        this.store.set({ online: false });
        this.#setPhone(false, false);
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.engine.pause();
    });
    window.addEventListener('keydown', (event) => {
      if (event.repeat) return;
      if (event.code === 'Space' || event.code === 'Enter') {
        // A focused button already handles these keys itself.
        if (event.target instanceof HTMLElement && event.target.closest('button, a, summary')) return;
        this.proceed();
      } else if (event.code === 'Escape' || event.code === 'KeyP') {
        this.togglePause();
      }
    });
  }

  async mount(container: HTMLElement): Promise<void> {
    await this.#renderer.init(container);
    this.#lastFrame = performance.now();
    requestAnimationFrame(this.#frame);
  }

  // ---- Commands from the desktop ------------------------------------------

  /** Does whatever comes next: start, resume or play again. */
  proceed(): void {
    const { phase } = this.engine.state;
    if (phase === 'paused') this.engine.resume();
    else if (phase === 'ready') this.engine.start();
    else if (phase === 'gameover') this.#restart();
  }

  restart(): void {
    this.#restart();
  }

  togglePause(): void {
    if (!this.engine.pause()) this.engine.resume();
  }

  setControls(controls: 'phone' | 'mouse'): void {
    this.#mouse?.stop();
    this.#mouse =
      controls === 'mouse' ? new MouseInput(this.engine, PLAYER, (x, y) => this.#renderer.toArena(x, y)) : null;
    this.store.set({ controls });
    this.#updatePlayer();
  }

  #restart(): void {
    if (performance.now() - this.#gameOverAt > RESTART_GUARD_MS) this.engine.restart();
  }

  // ---- Network -------------------------------------------------------------

  #receive(message: ServerMessage): void {
    switch (message.t) {
      case 'host.welcome': {
        const { session, token, controllerUrl, certificateUrl, secure } = message;
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ session, token }));
        this.store.set({ online: true, serverFull: false, pairing: { controllerUrl, certificateUrl, secure } });
        break;
      }
      case 'player.presence':
        if (message.player === PLAYER) this.#setPhone(message.connected, false);
        break;
      case 'from-player':
        if (message.player === PLAYER) this.#receiveFromPhone(message.message);
        break;
      case 'error':
        if (message.code === 'server-full') this.store.set({ serverFull: true });
        if (message.code === 'replaced') {
          this.#socket.stop();
          this.store.set({ replaced: true });
        }
        break;
    }
  }

  #receiveFromPhone(message: PlayerMessage): void {
    this.#lastPhoneMessage = performance.now();
    if (!this.#phoneConnected) this.#setPhone(true, this.#phoneCalibrated);
    switch (message.t) {
      case 'calibration':
        this.store.set({ tilt: message.tilt });
        this.#setPhone(true, message.ready);
        break;
      case 'input': {
        const movement = this.#input.accept(message);
        if (!movement || this.#mouse) break;
        this.engine.command(PLAYER, { type: 'move', dx: movement.dx, dy: movement.dy });
        this.engine.command(PLAYER, { type: 'rotate', angle: movement.angle });
        break;
      }
      case 'action':
        this.#perform(message.name);
        break;
    }
  }

  #perform(action: ActionName): void {
    const { phase } = this.engine.state;
    if (action === 'boost') this.engine.command(PLAYER, { type: 'activate-bonus' });
    else if (action === 'pause') this.engine.pause();
    else if (action === 'resume') this.engine.resume();
    else if (action === 'start' && phase === 'ready') this.engine.start();
    else if (action === 'restart' && phase === 'gameover') this.#restart();
  }

  #setPhone(connected: boolean, calibrated: boolean): void {
    this.#phoneConnected = connected;
    this.#phoneCalibrated = calibrated;
    if (connected) this.#lastPhoneMessage = performance.now();
    const wasPaired = this.store.get().phone !== 'absent';
    this.store.set({ phone: connected ? (calibrated ? 'ready' : 'calibrating') : wasPaired ? 'lost' : 'absent' });
    this.#updatePlayer();
    this.#sendState();
  }

  #updatePlayer(): void {
    const mouse = this.#mouse !== null;
    this.engine.setPlayerStatus(PLAYER, {
      connected: mouse || this.#phoneConnected,
      calibrated: mouse || this.#phoneCalibrated,
    });
  }

  #sendState(): void {
    const { state, config, survivalSeconds } = this.engine;
    const player = this.engine.player(PLAYER)!;
    const { tickRate } = config.simulation;
    const message: StateMessage = {
      t: 'state',
      phase: state.phase,
      time: Math.round(survivalSeconds * 1000),
      stored: player.storedBonus,
      active: player.activeBonus?.kind ?? null,
      remaining: Math.round(((player.activeBonus?.ticksLeft ?? 0) / tickRate) * 1000),
      duration: config.powerBoost.durationSeconds * 1000,
    };
    this.#socket.send({ t: 'to-player', player: PLAYER, message });
    this.#lastStateSent = performance.now();
  }

  // ---- Frame loop ----------------------------------------------------------

  #frame = (now: number): void => {
    requestAnimationFrame(this.#frame);
    const elapsed = Math.min(MAX_FRAME_SECONDS, Math.max(0, (now - this.#lastFrame) / 1000));
    this.#lastFrame = now;

    if (this.#phoneConnected && performance.now() - this.#lastPhoneMessage > NETWORK.inputTimeoutMs) {
      // Still connected but silent: locked screen, backgrounded tab or a stalled network.
      const calibrated = this.#phoneCalibrated;
      this.#setPhone(false, false);
      this.#phoneCalibrated = calibrated;
    }
    this.#mouse?.update(elapsed);

    const step = 1 / this.engine.config.simulation.tickRate;
    this.#accumulator += elapsed;
    while (this.#accumulator >= step) {
      this.engine.step();
      this.#accumulator -= step;
    }

    const events = this.engine.drainEvents();
    for (const event of events) {
      if (event.type === 'phase' && event.phase === 'gameover') this.#gameOverAt = performance.now();
      this.#renderer.handle(event);
    }
    this.#renderer.draw(this.#accumulator / step, elapsed);

    const isNotable = events.some((e) => e.type === 'phase' || e.type.startsWith('bonus-'));
    if (isNotable || now - this.#lastStateSent > NETWORK.stateIntervalMs) this.#sendState();
    if (isNotable || now - this.#lastUiUpdate > UI_INTERVAL_MS) this.#updateUi(now);
  };

  #updateUi(now: number): void {
    this.#lastUiUpdate = now;
    const { state, config, survivalSeconds } = this.engine;
    this.store.set({
      phase: state.phase,
      pauseReason: state.pauseReason,
      countdown: Math.ceil(state.countdownTicks / config.simulation.tickRate),
      timeMs: Math.floor(survivalSeconds * 1000),
    });
  }
}

/** Survives a reload of this tab, so the phone stays paired; other tabs get their own session. */
function readSavedSession(): { session?: string; token?: string } {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as { session?: string; token?: string };
  } catch {
    return {};
  }
}
