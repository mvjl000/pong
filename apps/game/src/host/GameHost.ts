import { createStayAwake, ReconnectingSocket, Store } from '@tiltball/client';
import { NETWORK, PLAYERS, SCREEN } from '@tiltball/config';
import { GameEngine, type Mode, type PauseReason, type Phase, type PlayerId } from '@tiltball/game-engine';
import type { ActionName, PlayerMessage, SeatStatus, ServerMessage } from '@tiltball/protocol';
import { SoundEffects, type SoundStatus } from '../audio/SoundEffects.ts';
import { MouseInput } from '../input/MouseInput.ts';
import { Renderer } from '../render/Renderer.ts';
import { Seat } from './Seat.ts';

export interface Pairing {
  controllerUrl: string;
  certificateUrl: string | null;
  secure: boolean;
}

export interface SeatSnapshot {
  id: PlayerId;
  status: SeatStatus;
  byMouse: boolean;
  inGame: boolean;
  score: number;
}

/** What React needs to know. Updated about ten times a second, never per physics step. */
export interface HostSnapshot {
  online: boolean;
  serverFull: boolean;
  /** Another tab has taken over this session. */
  replaced: boolean;
  pairing: Pairing | null;
  sound: SoundStatus;
  seats: SeatSnapshot[];
  phase: Phase;
  mode: Mode;
  canStart: boolean;
  pauseReason: PauseReason | null;
  lastPoint: PlayerId | null;
  winner: PlayerId | null;
  /** Whose paddle gave way, if that is how the ball was lost last. */
  gaveWay: PlayerId | null;
  countdown: number;
  timeMs: number;
}

const STORAGE_KEY = 'tiltball-session';
/** The seat that mouse and keyboard take. Phones fill seats from the first, so one phone can play the mouse. */
const MOUSE_SEAT = PLAYERS.at(-1)!.id;
/** Longest stretch of real time simulated in one frame; beyond it the game slows down. */
const MAX_FRAME_SECONDS = 0.1;
const UI_INTERVAL_MS = 100;
/** Ignores restarts right after losing, when a player may still be tapping away. */
const RESTART_GUARD_MS = 700;

/** Runs the authoritative game: connects engine, renderer, network and input. */
export class GameHost {
  readonly engine = new GameEngine({ playerIds: PLAYERS.map((p) => p.id) });
  readonly store = new Store<HostSnapshot>({
    online: false,
    serverFull: false,
    replaced: false,
    pairing: null,
    sound: 'off',
    seats: PLAYERS.map(({ id }) => ({ id, status: 'open', byMouse: false, inGame: false, score: 0 })),
    phase: 'waiting',
    mode: 'solo',
    canStart: false,
    pauseReason: null,
    lastPoint: null,
    winner: null,
    gaveWay: null,
    countdown: 0,
    timeMs: 0,
  });
  readonly #renderer = new Renderer(this.engine);
  readonly #sounds = new SoundEffects(this.engine.config, (sound) => this.store.set({ sound }));
  readonly #awake = createStayAwake(SCREEN.lockTimeoutMs, '/stay-awake.mp4');
  readonly #socket: ReconnectingSocket;
  readonly #seats = PLAYERS.map(({ id }) => new Seat(id));
  #mouse: MouseInput | null = null;
  #lastFrame = performance.now();
  #accumulator = 0;
  #lastUiUpdate = 0;
  #lastStateSent = 0;
  #gameOverAt = 0;
  /** When someone last did something, here or on a phone. Tilting doesn't count: no hand is ever still. */
  #lastActivity = performance.now();
  /** Who was on their last chance in the previous frame. */
  #lastChances = '';

  constructor() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    this.#socket = new ReconnectingSocket(`${scheme}://${location.host}${NETWORK.socketPath}`, NETWORK, {
      onOpen: () => this.#socket.send({ t: 'host.hello', ...readSavedSession() }),
      onMessage: (message) => this.#receive(message),
      onClose: () => {
        this.store.set({ online: false });
        for (const seat of this.#seats) {
          seat.phoneLeft();
          this.#seatChanged(seat);
        }
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.engine.pause();
    });
    window.addEventListener('pointerdown', this.#noteActivity);
    window.addEventListener('keydown', (event) => {
      this.#noteActivity();
      if (event.repeat) return;
      if (event.code === 'Space' || event.code === 'Enter') {
        // A focused button already handles these keys itself.
        if (event.target instanceof HTMLElement && event.target.closest('button, a, summary')) return;
        this.proceed();
      } else if (event.code === 'Escape' || event.code === 'KeyP') {
        this.togglePause();
      } else if (event.code === 'KeyM') {
        this.toggleSound();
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
    else if (phase === 'gameover') this.restart();
  }

  restart(): void {
    if (performance.now() - this.#gameOverAt > RESTART_GUARD_MS) this.engine.restart();
  }

  returnToLobby(): void {
    this.engine.returnToLobby();
  }

  togglePause(): void {
    if (!this.engine.pause()) this.engine.resume();
  }

  toggleSound(): void {
    // When blocked, the player is asking for sound, not for silence.
    this.#sounds.setEnabled(this.store.get().sound !== 'on');
  }

  /** Lets someone at the computer play with mouse and keyboard, alone or against a phone. */
  setMouse(enabled: boolean): void {
    const seat = this.#seat(MOUSE_SEAT)!;
    this.#mouse?.stop();
    this.#mouse = enabled
      ? new MouseInput(this.engine, seat.id, (x, y) => this.#renderer.toArena(x, y))
      : null;
    seat.byMouse = enabled;
    this.#seatChanged(seat);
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
      case 'player.presence': {
        const seat = this.#seat(message.player);
        if (!seat) break;
        if (message.connected) {
          // Phones take precedence over the mouse.
          if (seat.byMouse) this.setMouse(false);
          seat.phoneJoined();
        } else {
          seat.phoneLeft();
        }
        this.#seatChanged(seat);
        break;
      }
      case 'from-player': {
        const seat = this.#seat(message.player);
        if (seat) this.#receiveFromPhone(seat, message.message);
        break;
      }
      case 'error':
        if (message.code === 'server-full') this.store.set({ serverFull: true });
        if (message.code === 'replaced') {
          this.#socket.stop();
          this.store.set({ replaced: true });
        }
        break;
    }
  }

  #receiveFromPhone(seat: Seat, message: PlayerMessage): void {
    if (seat.heard()) this.#seatChanged(seat);
    switch (message.t) {
      case 'calibration':
        seat.setCalibrated(message.ready);
        this.#seatChanged(seat);
        break;
      case 'input': {
        const movement = seat.input.accept(message);
        if (!movement) break;
        this.engine.command(seat.id, { type: 'move', dx: movement.dx, dy: movement.dy });
        this.engine.command(seat.id, { type: 'rotate', angle: movement.angle });
        break;
      }
      case 'action':
        this.#perform(seat, message.name);
        break;
    }
  }

  #perform(seat: Seat, action: ActionName): void {
    this.#noteActivity();
    const { phase } = this.engine.state;
    if (action === 'swing') this.engine.command(seat.id, { type: 'swing' });
    else if (action === 'start' && phase === 'ready') this.engine.start();
    else if (action === 'restart' && phase === 'gameover') this.restart();
    // Someone waiting for the next game has no say in this one.
    else if (!this.engine.player(seat.id)?.inGame) return;
    else if (action === 'pause') this.engine.pause();
    else if (action === 'resume') this.engine.resume();
    else if (action === 'lobby') this.engine.returnToLobby();
  }

  #seat(id: PlayerId): Seat | undefined {
    return this.#seats.find((seat) => seat.id === id);
  }

  #seatChanged(seat: Seat): void {
    this.#noteActivity();
    this.engine.setPlayerStatus(seat.id, { connected: seat.connected, calibrated: seat.calibrated });
    this.#updateUi();
    this.#sendStates();
  }

  #isLastChance(id: PlayerId): boolean {
    const touches = this.engine.player(id)?.paddle.softTouches ?? 0;
    return touches >= this.engine.config.swing.maxSoftTouches;
  }

  /** Tells every phone how the game looks from its side. */
  #sendStates(): void {
    this.#lastStateSent = performance.now();
    const { state, config, survivalSeconds } = this.engine;
    const { tickRate } = config.simulation;
    for (const seat of this.#seats) {
      if (!seat.connected || seat.byMouse) continue;
      const you = this.engine.player(seat.id)!;
      const rivalSeat = this.#seats.find((other) => other !== seat)!;
      const rival = this.engine.player(rivalSeat.id)!;
      const side = (id: PlayerId | null) => (id === null ? null : id === you.id ? 'you' : 'rival');
      this.#socket.send({
        t: 'to-player',
        player: you.id,
        message: {
          t: 'state',
          phase: state.phase,
          mode: state.mode,
          inGame: you.inGame,
          rival: rivalSeat.status,
          score: { you: you.score, rival: rival.score },
          lastPoint: side(state.lastPoint),
          winner: side(state.winner),
          time: Math.round(survivalSeconds * 1000),
          lastChance: this.#isLastChance(you.id),
          effects: Object.entries(you.effects).map(([kind, { ticksLeft, totalTicks }]) => ({
            kind,
            remaining: Math.round((ticksLeft / tickRate) * 1000),
            duration: Math.round((totalTicks / tickRate) * 1000),
          })),
        },
      });
    }
  }

  // ---- Frame loop ----------------------------------------------------------

  #frame = (now: number): void => {
    requestAnimationFrame(this.#frame);
    const elapsed = Math.min(MAX_FRAME_SECONDS, Math.max(0, (now - this.#lastFrame) / 1000));
    this.#lastFrame = now;

    for (const seat of this.#seats) {
      if (seat.checkSilence()) this.#seatChanged(seat);
      const { phase } = this.engine.state;
      if ((phase === 'waiting' || phase === 'ready') && this.#socket.isOpen && seat.releaseIfAbandoned()) {
        this.#socket.send({ t: 'release-seat', player: seat.id });
        this.#seatChanged(seat);
      }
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
      if (event.type === 'phase') this.#noteActivity();
      if (event.type === 'phase' && event.phase === 'gameover') this.#gameOverAt = performance.now();
      this.#renderer.handle(event);
      this.#sounds.handle(event);
    }
    this.#renderer.draw(this.#accumulator / step, elapsed);

    const isNotable = events.some((e) => e.type === 'phase' || e.type.startsWith('effect-'));
    const lastChances = this.#seats.map(({ id }) => this.#isLastChance(id)).join();
    const isUrgent = lastChances !== this.#lastChances;
    this.#lastChances = lastChances;
    if (isNotable || isUrgent || now - this.#lastStateSent > NETWORK.stateIntervalMs) this.#sendStates();
    if (isNotable || now - this.#lastUiUpdate > UI_INTERVAL_MS) this.#updateUi();
    this.#keepScreenOn();
  };

  #noteActivity = (): void => {
    this.#lastActivity = performance.now();
  };

  /** Always during play; otherwise only until everyone seems to have left. */
  #keepScreenOn(): void {
    const { phase } = this.engine.state;
    const isRunning = phase === 'countdown' || phase === 'playing';
    this.#awake.set(isRunning || performance.now() - this.#lastActivity < SCREEN.idleAwakeMs);
  }

  #updateUi(): void {
    this.#lastUiUpdate = performance.now();
    const { state, config, survivalSeconds, canStart } = this.engine;
    const previous = this.store.get().seats;
    const seats = this.#seats.map(({ id, status, byMouse }): SeatSnapshot => {
      const { inGame, score } = this.engine.player(id)!;
      return { id, status, byMouse, inGame, score };
    });
    this.store.set({
      // Same array when nothing changed, so React has nothing to do.
      seats: JSON.stringify(seats) === JSON.stringify(previous) ? previous : seats,
      phase: state.phase,
      mode: state.mode,
      canStart,
      pauseReason: state.pauseReason,
      lastPoint: state.lastPoint,
      winner: state.winner,
      gaveWay: state.gaveWay,
      countdown: Math.ceil(state.countdownTicks / config.simulation.tickRate),
      timeMs: Math.floor(survivalSeconds * 1000),
    });
  }
}

/** Survives a reload of this tab, so phones stay paired; other tabs get their own session. */
function readSavedSession(): { session?: string; token?: string } {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as { session?: string; token?: string };
  } catch {
    return {};
  }
}
