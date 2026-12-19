/**
 * Gameplay tuning. Distances are arena units, times are seconds, angles are radians.
 * The engine reads these values live, so they can be changed while the game runs
 * (see "Tuning" in the README).
 */
export interface HitConfig {
  restitution: number;
  /** Share of the paddle's velocity passed to the ball. */
  momentumTransfer: number;
  /** Share of the paddle's sideways motion dragged onto the ball. */
  surfaceGrip: number;
  /** Share of the ball's own speed along the paddle that it keeps. */
  glide: number;
  /** Slowest speed at which the ball may leave the paddle surface. */
  minBounceSpeed: number;
  /** Fastest the ball may leave a hit. */
  maxExitSpeed: number;
}

export interface GameConfig {
  arena: { width: number; height: number };
  simulation: {
    /** Physics steps per second. */
    tickRate: number;
    countdownSeconds: number;
  };
  ball: {
    radius: number;
    serveSpeed: number;
    /** Serve direction is random within this angle either side of straight down. */
    serveSpread: number;
    serveY: number;
    gravity: number;
    /** Above this speed the ball gradually slows back down. */
    cruiseSpeed: number;
    /** How quickly excess speed fades, per second. */
    excessSpeedDecay: number;
    /** Absolute limit. */
    maxSpeed: number;
    wallRestitution: number;
  };
  paddle: {
    width: number;
    height: number;
    maxSpeed: number;
    maxAngularSpeed: number;
    /** How fast its length changes when an effect starts or ends, in units per second. */
    resizeSpeed: number;
    /** How tightly the paddle follows its target, per second. Higher is snappier. */
    followRate: number;
    angularFollowRate: number;
    /** Smoothing window for the velocity used in hits; makes flick timing forgiving. */
    hitVelocityWindow: number;
  };
  /** A hit the player timed with a tap. */
  timedHit: HitConfig;
  /** Any other touch: the paddle swallows most of the ball's speed. */
  softHit: HitConfig;
  swing: {
    /** A tap this long before the ball arrives still makes it a timed hit. */
    earlySeconds: number;
    /** So does a tap this long after, which also makes up for network delay. */
    lateSeconds: number;
    /** A tap that hits nothing blocks the next one for this long, so hammering doesn't help. */
    recoverySeconds: number;
    /** Soft touches in a row before the ball slips through, so it can't just be balanced forever. */
    maxSoftTouches: number;
    /** Touches closer together than this are one landing, so a trembling hand isn't counted twice. */
    landingSeconds: number;
  };
  contact: {
    /** The paddle behaves as if slightly convex; this is the normal's tilt at its ends. */
    crown: number;
    /** Contact must be broken for this long before the next one counts as a new hit. */
    cooldown: number;
  };
  /** Stops the ball being held forever between the paddle and a wall. */
  antiStall: {
    /** Contacts tolerated in a burst before the paddle lets the ball through. */
    burst: number;
    /** Contacts forgiven per second. */
    recovery: number;
    ghostSeconds: number;
  };
  effect: {
    radius: number;
    firstSpawnSeconds: [min: number, max: number];
    spawnSeconds: [min: number, max: number];
    lifetimeSeconds: number;
    maxOnScreen: number;
    /** Bubbles keep this far from the walls. */
    margin: number;
    /** Bubbles spawn in this top portion of the arena. */
    zoneHeight: number;
    /** Bubbles never appear this close to the ball. */
    clearance: number;
    /** How long the floor stays solid. */
    floorSeconds: number;
    /** How long the paddle stays longer, and by how much. */
    longPaddleSeconds: number;
    longPaddleFactor: number;
    /** The same for the effect that makes it shorter. */
    shortPaddleSeconds: number;
    shortPaddleFactor: number;
    /** How long the opponent's left and right stay swapped. */
    flipSeconds: number;
  };
  versus: {
    /** Points needed to win a match. */
    pointsToWin: number;
    /** Break between a point and the next serve. */
    breakSeconds: number;
  };
}

const DEG = Math.PI / 180;

export function createGameConfig(): GameConfig {
  return {
    arena: { width: 1600, height: 900 },
    simulation: { tickRate: 240, countdownSeconds: 3 },
    ball: {
      radius: 16,
      serveSpeed: 420,
      serveSpread: 32 * DEG,
      serveY: 230,
      gravity: 260,
      cruiseSpeed: 780,
      excessSpeedDecay: 0.6,
      maxSpeed: 2500,
      wallRestitution: 0.98,
    },
    paddle: {
      width: 210,
      height: 18,
      maxSpeed: 2400,
      maxAngularSpeed: 14,
      resizeSpeed: 500,
      followRate: 45,
      angularFollowRate: 40,
      hitVelocityWindow: 0.02,
    },
    timedHit: {
      restitution: 1,
      momentumTransfer: 0.35,
      surfaceGrip: 0.2,
      glide: 1,
      // Enough to reach the ceiling, so a ball that has gone soft can be brought back into play.
      minBounceSpeed: 650,
      maxExitSpeed: 1600,
    },
    softHit: {
      restitution: 0.2,
      momentumTransfer: 0.1,
      surfaceGrip: 0.2,
      glide: 0.6,
      minBounceSpeed: 90,
      maxExitSpeed: 350,
    },
    swing: { earlySeconds: 0.18, lateSeconds: 0.08, recoverySeconds: 0.5, maxSoftTouches: 3, landingSeconds: 0.35 },
    contact: {
      crown: 4 * DEG,
      cooldown: 0.04,
    },
    antiStall: { burst: 7, recovery: 3, ghostSeconds: 0.5 },
    effect: {
      radius: 34,
      firstSpawnSeconds: [4, 6],
      spawnSeconds: [7, 11],
      lifetimeSeconds: 10,
      maxOnScreen: 2,
      margin: 130,
      zoneHeight: 0.6,
      clearance: 220,
      floorSeconds: 5,
      longPaddleSeconds: 10,
      longPaddleFactor: 1.5,
      shortPaddleSeconds: 10,
      shortPaddleFactor: 0.5,
      flipSeconds: 4,
    },
    versus: { pointsToWin: 5, breakSeconds: 2 },
  };
}
