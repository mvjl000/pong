/**
 * Wire messages. Phone and desktop each hold one socket to the server, which relays
 * between them and stamps phone messages with the sender's player id.
 */

export type PlayerId = string;
export type GamePhase = 'waiting' | 'ready' | 'countdown' | 'playing' | 'paused' | 'gameover';

/** Actions name their intent, so one that arrives late cannot trigger something else. */
export const ACTIONS = ['start', 'resume', 'restart', 'pause', 'lobby', 'swing'] as const;
export type ActionName = (typeof ACTIONS)[number];

// ---- Phone → desktop -------------------------------------------------------

export interface InputMessage {
  t: 'input';
  /** Identifies one continuous input stream; changes whenever the phone reconnects. */
  e: number;
  /** Increases by one per message within a stream. */
  s: number;
  /** Total movement since the stream began, in arena units. Totals make lost updates harmless. */
  x: number;
  y: number;
  /** Absolute paddle angle in radians, clockwise positive. */
  a: number;
}

export interface CalibrationMessage {
  t: 'calibration';
  ready: boolean;
  /** Whether rotation comes from the motion sensor or from the touch fallback. */
  tilt: boolean;
}

export interface ActionMessage {
  t: 'action';
  name: ActionName;
}

export type PlayerMessage = InputMessage | CalibrationMessage | ActionMessage;

// ---- Desktop → phone -------------------------------------------------------

export type GameMode = 'solo' | 'versus';
export type SeatStatus = 'open' | 'calibrating' | 'ready' | 'lost';
export type Side = 'you' | 'rival';

export interface EffectState {
  kind: string;
  /** Milliseconds left, and how many there were to begin with. */
  remaining: number;
  duration: number;
}

/** The game as seen by one player. */
export interface StateMessage {
  t: 'state';
  phase: GamePhase;
  mode: GameMode;
  /** False for someone who joined while a game was already running. */
  inGame: boolean;
  /** The other player's seat, whether or not they are in this game. */
  rival: SeatStatus;
  score: { you: number; rival: number };
  lastPoint: Side | null;
  winner: Side | null;
  /** Survival time in milliseconds. */
  time: number;
  /** The paddle gives way at the next soft touch. */
  lastChance: boolean;
  /** Effects working for the player right now. */
  effects: EffectState[];
}

// ---- Client → server -------------------------------------------------------

export interface HostHello {
  t: 'host.hello';
  /** Present when resuming a session after a reload or connection loss. */
  session?: string;
  token?: string;
}

export interface ControllerHello {
  t: 'controller.hello';
  session: string;
  token?: string;
}

export interface Ping {
  t: 'ping';
}

export type ClientMessage =
  | HostHello
  | ControllerHello
  | Ping
  | PlayerMessage
  /** The desktop gives a disconnected player's seat to whoever joins next. */
  | { t: 'release-seat'; player: PlayerId }
  | { t: 'to-player'; player: PlayerId; message: StateMessage };

// ---- Server → client -------------------------------------------------------

export type ErrorCode = 'session-not-found' | 'session-full' | 'replaced' | 'server-full';

export type ServerMessage =
  | { t: 'pong' }
  | { t: 'error'; code: ErrorCode }
  | {
      t: 'host.welcome';
      session: string;
      token: string;
      controllerUrl: string;
      /** Where the phone can download the local certificate; null when not needed. */
      certificateUrl: string | null;
      /** False when the controller URL is plain HTTP, where phones block motion sensors. */
      secure: boolean;
    }
  | { t: 'controller.welcome'; player: PlayerId; token: string; host: boolean }
  | { t: 'host.presence'; connected: boolean }
  | { t: 'player.presence'; player: PlayerId; connected: boolean }
  | { t: 'from-player'; player: PlayerId; message: PlayerMessage }
  | StateMessage;
