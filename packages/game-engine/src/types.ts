export type PlayerId = string;
/** One player survives as long as possible; two score against each other. */
export type Mode = 'solo' | 'versus';
/** `waiting` and `ready` are the lobby: not yet, or already, possible to start. */
export type Phase = 'waiting' | 'ready' | 'countdown' | 'playing' | 'paused' | 'gameover';

export interface Zone {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Coordinates are arena units with y pointing down; angles are radians, clockwise positive. */
export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Position at the start of the current step, for sweeping and render interpolation. */
  prevX: number;
  prevY: number;
  lastHitBy: PlayerId | null;
}

export interface Paddle {
  x: number;
  y: number;
  angle: number;
  prevX: number;
  prevY: number;
  prevAngle: number;
  /** Where the player wants the paddle; it follows under a speed limit. */
  targetX: number;
  targetY: number;
  targetAngle: number;
  vx: number;
  vy: number;
  omega: number;
  /** Briefly smoothed velocity, used for momentum transfer. */
  hitVx: number;
  hitVy: number;
  hitOmega: number;
  /** Seconds during which contacts add no energy. */
  cooldown: number;
  /** Recent contacts, draining over time; a burst means the ball is trapped. */
  contactHeat: number;
  /** Seconds during which the ball passes through. */
  ghost: number;
}

export type BonusKind = 'power-boost';

export interface Bubble {
  id: number;
  kind: BonusKind;
  x: number;
  y: number;
  ageTicks: number;
  lifeTicks: number;
}

export interface Player {
  id: PlayerId;
  connected: boolean;
  calibrated: boolean;
  /** Takes part in the current game, or will in the one about to start. */
  inGame: boolean;
  /** The part of the arena this player's paddle may occupy. */
  zone: Zone;
  score: number;
  paddle: Paddle;
  storedBonus: BonusKind | null;
  activeBonus: { kind: BonusKind; ticksLeft: number } | null;
}

export type PauseReason = 'player' | 'connection';

export interface GameState {
  phase: Phase;
  mode: Mode;
  pauseReason: PauseReason | null;
  countdownTicks: number;
  /** Physics steps survived; excludes countdowns and pauses. */
  playTicks: number;
  /** Who scored most recently in this match, and who won it. */
  lastPoint: PlayerId | null;
  winner: PlayerId | null;
  ball: Ball;
  players: Player[];
  bubbles: Bubble[];
}

export type PlayerCommand =
  | { type: 'move'; dx: number; dy: number }
  | { type: 'rotate'; angle: number }
  | { type: 'activate-bonus' };

export type GameEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'paddle-hit'; player: PlayerId; x: number; y: number; nx: number; ny: number; speed: number; boosted: boolean }
  | { type: 'wall-hit'; x: number; y: number; nx: number; ny: number; speed: number }
  | { type: 'ball-lost'; player: PlayerId; x: number }
  | { type: 'bonus-spawned'; bubble: Bubble }
  | { type: 'bonus-collected'; player: PlayerId; bubble: Bubble }
  | { type: 'bonus-activated'; player: PlayerId; kind: BonusKind }
  | { type: 'bonus-expired'; player: PlayerId; kind: BonusKind };
