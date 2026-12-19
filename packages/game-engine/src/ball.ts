import type { GameConfig, HitConfig } from '@tiltball/config';
import { type Contact, overlapRoundedBox, sweepRoundedBox } from './geometry.ts';
import { clampToZone } from './paddle.ts';
import type { Ball, Paddle, PlayerId, Strike, Zone } from './types.ts';

/** Gap left after a contact so the next step starts outside the collider. */
const SKIN = 0.01;

export interface BallContact extends Contact {
  x: number;
  y: number;
  /** The ball's speed on arrival or departure, whichever is higher. */
  speed: number;
}

export interface PaddleContact extends BallContact {
  timed: boolean;
  counted: boolean;
  softTouches: number;
}

/** A stretch of the bottom edge that is solid for now. */
export interface Floor {
  owner: PlayerId;
  left: number;
  right: number;
}

interface Pose {
  x: number;
  y: number;
  angle: number;
}

function toLocal(pose: Pose, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  const dx = x - pose.x;
  const dy = y - pose.y;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

function rotate(angle: number, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

function limitSpeed(ball: Ball, max: number): void {
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > max) {
    ball.vx *= max / speed;
    ball.vy *= max / speed;
  }
}

export function moveBall(config: GameConfig, ball: Ball, dt: number): void {
  const { gravity, cruiseSpeed, excessSpeedDecay, maxSpeed } = config.ball;
  ball.prevX = ball.x;
  ball.prevY = ball.y;
  ball.vy += gravity * dt;

  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > cruiseSpeed) {
    limitSpeed(ball, cruiseSpeed + (speed - cruiseSpeed) * Math.exp(-excessSpeedDecay * dt));
  }
  limitSpeed(ball, maxSpeed);
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
}

/**
 * Resolves the ball against one paddle for the step just taken. Sweeping in the paddle's
 * moving frame means neither can pass through the other, however fast they go.
 * Returns the contact if it was a new hit that changed the ball's course.
 */
export function collideWithPaddle(
  config: GameConfig,
  ball: Ball,
  paddle: Paddle,
): PaddleContact | null {
  const { radius } = config.ball;
  const halfW = paddle.width / 2;
  const halfH = config.paddle.height / 2;

  const before = { x: paddle.prevX, y: paddle.prevY, angle: paddle.prevAngle };
  const from = toLocal(before, ball.prevX, ball.prevY);
  const to = toLocal(paddle, ball.x, ball.y);

  const sweep = overlapRoundedBox(from.x, from.y, halfW, halfH, radius)
    ? null
    : sweepRoundedBox(from.x, from.y, to.x, to.y, halfW, halfH, radius);
  let normal: Contact;
  if (sweep) {
    normal = sweep;
    to.x = from.x + (to.x - from.x) * sweep.t + sweep.nx * SKIN;
    to.y = from.y + (to.y - from.y) * sweep.t + sweep.ny * SKIN;
  } else {
    const overlap = overlapRoundedBox(to.x, to.y, halfW, halfH, radius);
    if (!overlap) return null;
    normal = overlap;
    to.x += overlap.nx * (overlap.depth + SKIN);
    to.y += overlap.ny * (overlap.depth + SKIN);
  }

  const offset = rotate(paddle.angle, to.x, to.y);
  ball.x = paddle.x + offset.x;
  ball.y = paddle.y + offset.y;
  return bounceOffPaddle(config, ball, paddle, normal, to.x / halfW);
}

function bounceOffPaddle(
  config: GameConfig,
  ball: Ball,
  paddle: Paddle,
  localNormal: Contact,
  /** Where along the paddle the ball touched, -1..1. */
  along: number,
): PaddleContact | null {
  // Lean the normal outwards towards the paddle's ends, on its two long faces only.
  const lean = Math.abs(localNormal.ny) > 0.99 ? config.contact.crown * Math.max(-1, Math.min(1, along)) : 0;
  const leaned = rotate(lean * Math.sign(-localNormal.ny), localNormal.nx, localNormal.ny);
  const n = rotate(paddle.angle, leaned.x, leaned.y);

  // Velocity of the paddle surface where it meets the ball: linear plus angular.
  const rx = ball.x - n.x * config.ball.radius - paddle.x;
  const ry = ball.y - n.y * config.ball.radius - paddle.y;
  const surfaceN = (paddle.vx - paddle.omega * ry) * n.x + (paddle.vy + paddle.omega * rx) * n.y;
  const hitVx = paddle.hitVx - paddle.hitOmega * ry;
  const hitVy = paddle.hitVy + paddle.hitOmega * rx;

  const ballN = ball.vx * n.x + ball.vy * n.y;
  if (ballN >= surfaceN) return null;

  const isTouching = paddle.cooldown > 0;
  // Renewed for as long as they touch, so one sustained push counts as one hit.
  paddle.cooldown = config.contact.cooldown;
  const timed = paddle.swing > 0;
  // A tap also hits a ball that is already lying on the paddle.
  if (isTouching && (paddle.wasTimed || !timed)) {
    // A soft push moves the ball along, but doesn't launch it.
    const exitN = paddle.wasTimed ? surfaceN : Math.max(ballN, Math.min(surfaceN, config.softHit.maxExitSpeed));
    ball.vx += (exitN - ballN) * n.x;
    ball.vy += (exitN - ballN) * n.y;
    limitSpeed(ball, config.ball.maxSpeed);
    return null;
  }

  const strike = { vx: ball.vx, vy: ball.vy, nx: n.x, ny: n.y, surfaceN, hitVx, hitVy };
  return hitBall(config, ball, paddle, strike, timed);
}

/** Sends the ball off a paddle, and notes on the paddle what kind of hit it was. */
export function hitBall(
  config: GameConfig,
  ball: Ball,
  paddle: Paddle,
  strike: Strike,
  timed: boolean,
): PaddleContact {
  Object.assign(ball, exitVelocity(timed ? config.timedHit : config.softHit, strike));
  paddle.wasTimed = timed;
  paddle.softHit = timed ? null : { strike, age: 0 };
  const counted = !timed && paddle.softTouchAge >= config.swing.landingSeconds;
  if (timed) {
    forgetSoftTouches(paddle);
    paddle.broken = false;
  } else if (counted) {
    paddle.softTouches++;
    paddle.softTouchAge = 0;
  }
  // A swing is used up by the hit, and the next one may follow at once.
  if (timed) paddle.swing = paddle.recovery = 0;

  const { nx, ny } = strike;
  return {
    x: ball.x - nx * config.ball.radius,
    y: ball.y - ny * config.ball.radius,
    nx,
    ny,
    speed: Math.max(Math.hypot(strike.vx, strike.vy), Math.hypot(ball.vx, ball.vy)),
    timed,
    counted,
    softTouches: paddle.softTouches,
  };
}

export function forgetSoftTouches(paddle: Paddle): void {
  paddle.softTouches = 0;
  paddle.softTouchAge = Infinity;
}

function exitVelocity(hit: HitConfig, strike: Strike): { vx: number; vy: number } {
  const { vx, vy, nx, ny, surfaceN, hitVx, hitVy } = strike;
  const [tx, ty] = [-ny, nx];
  const ballN = vx * nx + vy * ny;
  const hitN = hitVx * nx + hitVy * ny;
  const reflected = -hit.restitution * ballN + (1 + hit.restitution) * hit.momentumTransfer * hitN;
  const exitN = Math.max(reflected, surfaceN, hit.minBounceSpeed);
  const exitT = (vx * tx + vy * ty) * hit.glide + (hitVx * tx + hitVy * ty) * hit.surfaceGrip;
  const scale = Math.min(1, hit.maxExitSpeed / Math.hypot(exitN, exitT));
  return { vx: (exitN * nx + exitT * tx) * scale, vy: (exitN * ny + exitT * ty) * scale };
}

/**
 * Keeps the ball inside the left, right and top walls. Each wall is solid all the way
 * out, so a position check alone cannot miss it. The bottom is open except for `floors`.
 */
export function collideWithWalls(
  config: GameConfig,
  ball: Ball,
  floors: Floor[],
  onHit: (contact: BallContact, floorOf: PlayerId | null) => void,
): void {
  const { radius, wallRestitution } = config.ball;
  const { width, height } = config.arena;

  const left = ball.x < radius;
  if (left || ball.x > width - radius) {
    ball.x = left ? radius : width - radius;
    const n = left ? 1 : -1;
    if (ball.vx * n < 0) {
      const speed = Math.abs(ball.vx);
      ball.vx *= -wallRestitution;
      onHit({ x: left ? 0 : width, y: ball.y, nx: n, ny: 0, speed }, null);
    }
  }
  if (ball.y < radius) {
    ball.y = radius;
    if (ball.vy < 0) {
      const speed = -ball.vy;
      ball.vy *= -wallRestitution;
      onHit({ x: ball.x, y: 0, nx: 0, ny: 1, speed }, null);
    }
  }
  if (ball.y > height - radius) {
    const floor = floors.find((f) => ball.x >= f.left && ball.x < f.right);
    if (!floor) return;
    ball.y = height - radius;
    if (ball.vy > 0) {
      const speed = ball.vy;
      ball.vy *= -wallRestitution;
      onHit({ x: ball.x, y: height, nx: 0, ny: -1, speed }, floor.owner);
    }
  }
}

/**
 * If the ball is wedged between a paddle and a wall, the paddle gives way.
 * Returns true when it had to.
 */
export function yieldToBall(config: GameConfig, ball: Ball, paddle: Paddle, zone: Zone): boolean {
  const local = toLocal(paddle, ball.x, ball.y);
  const overlap = overlapRoundedBox(
    local.x,
    local.y,
    paddle.width / 2,
    config.paddle.height / 2,
    config.ball.radius,
  );
  if (!overlap) return false;
  const n = rotate(paddle.angle, overlap.nx, overlap.ny);
  const push = overlap.depth + SKIN;
  const size = { width: paddle.width, height: config.paddle.height };
  const next = clampToZone(size, zone, paddle.x - n.x * push, paddle.y - n.y * push, paddle.angle);
  paddle.x = next.x;
  paddle.y = next.y;
  return true;
}
