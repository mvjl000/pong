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

/** Everything that decides how the ball leaves a paddle, as it was when they met. */
export interface Strike {
  /** The ball's velocity on arrival. */
  vx: number;
  vy: number;
  /** Surface normal, pointing at the ball. */
  nx: number;
  ny: number;
  /** Speed of the paddle's surface along the normal. */
  surfaceN: number;
  /** The paddle's smoothed velocity at the point of contact. */
  hitVx: number;
  hitVy: number;
}

export interface Paddle {
  /** Current length; an effect changes it. */
  width: number;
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
  /** Seconds left in which a contact counts as timed, after the player has tapped. */
  swing: number;
  /** Seconds until the player can swing again. */
  recovery: number;
  /** Whether the latest hit was timed. */
  wasTimed: boolean;
  /** Soft landings since the last timed hit. */
  softTouches: number;
  /** Seconds since the latest one was counted. */
  softTouchAge: number;
  /** The latest soft hit, while a late tap can still turn it into a timed one. */
  softHit: { strike: Strike; age: number } | null;
  /** Recent contacts, draining over time; a burst means the ball is trapped. */
  contactHeat: number;
  /** Seconds during which the ball passes through. */
  ghost: number;
  /** Whether the paddle is in pieces for as long as that lasts; a late tap mends it at once. */
  broken: boolean;
}

/**
 * `floor`: the open bottom turns solid below the owner's part of the arena.
 * `long`: the owner's paddle is longer.
 * `short`: the owner's paddle is shorter, so this is one to avoid.
 * `flip`: the owner's left and right are swapped. It goes to the opponent of whoever collects it.
 */
export type EffectKind = 'floor' | 'long' | 'short' | 'flip';

export interface ActiveEffect {
  ticksLeft: number;
  totalTicks: number;
}

export interface Bubble {
  id: number;
  kind: EffectKind;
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
  /** Effects working for this player right now; never two that change the same thing. */
  effects: Partial<Record<EffectKind, ActiveEffect>>;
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
  /** Whose paddle gave way after too many soft touches, if that is how the ball was lost last. */
  gaveWay: PlayerId | null;
  ball: Ball;
  players: Player[];
  bubbles: Bubble[];
}

export type PlayerCommand =
  | { type: 'move'; dx: number; dy: number }
  | { type: 'rotate'; angle: number }
  /** Hits the ball properly, if it meets the paddle at about this moment. */
  | { type: 'swing' };

export type GameEvent =
  | { type: 'phase'; phase: Phase }
  /** `counted`: it used up one of the soft touches, of which `softTouches` are now gone. */
  | {
      type: 'paddle-hit';
      player: PlayerId;
      x: number;
      y: number;
      nx: number;
      ny: number;
      speed: number;
      timed: boolean;
      counted: boolean;
      softTouches: number;
    }
  /** The ball passes through for a moment. */
  | { type: 'paddle-broke'; player: PlayerId; x: number; y: number }
  /** `floorOf` names the player whose solid floor it was, if it was one. */
  | { type: 'wall-hit'; x: number; y: number; nx: number; ny: number; speed: number; floorOf: PlayerId | null }
  | { type: 'ball-lost'; player: PlayerId; x: number }
  | { type: 'effect-spawned'; bubble: Bubble }
  /** `target` is the player it works on: the one who collected it, or their opponent. */
  | { type: 'effect-collected'; player: PlayerId; target: PlayerId; bubble: Bubble }
  | { type: 'effect-expired'; player: PlayerId; kind: EffectKind };
