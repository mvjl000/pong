import type { GameConfig } from '@tiltball/config';
import type { Paddle, Zone } from './types.ts';

type PaddleConfig = GameConfig['paddle'];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Half the width and height of the paddle's axis-aligned bounds at an angle. */
export function paddleExtents(config: PaddleConfig, angle: number): { x: number; y: number } {
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  return {
    x: (config.width * c + config.height * s) / 2,
    y: (config.width * s + config.height * c) / 2,
  };
}

/** Nearest position to (x, y) where the paddle, at this angle, fits inside the zone. */
export function clampToZone(
  config: PaddleConfig,
  zone: Zone,
  x: number,
  y: number,
  angle: number,
): { x: number; y: number } {
  const extents = paddleExtents(config, angle);
  return {
    x: clamp(x, zone.left + extents.x, zone.right - extents.x),
    y: clamp(y, zone.top + extents.y, zone.bottom - extents.y),
  };
}

export function createPaddle(config: PaddleConfig, zone: Zone): Paddle {
  const x = (zone.left + zone.right) / 2;
  const y = zone.top + (zone.bottom - zone.top) * 0.8;
  const start = clampToZone(config, zone, x, y, 0);
  return {
    ...start,
    angle: 0,
    prevX: start.x,
    prevY: start.y,
    prevAngle: 0,
    targetX: start.x,
    targetY: start.y,
    targetAngle: 0,
    vx: 0,
    vy: 0,
    omega: 0,
    hitVx: 0,
    hitVy: 0,
    hitOmega: 0,
    cooldown: 0,
    swing: 0,
    recovery: 0,
    wasTimed: false,
    softTouches: 0,
    softTouchAge: Infinity,
    softHit: null,
    contactHeat: 0,
    ghost: 0,
    broken: false,
  };
}

/** Moves the target, keeping it reachable so dragging past a wall never builds up slack. */
export function moveTarget(config: PaddleConfig, zone: Zone, paddle: Paddle, dx: number, dy: number): void {
  const target = clampToZone(config, zone, paddle.targetX + dx, paddle.targetY + dy, paddle.targetAngle);
  paddle.targetX = target.x;
  paddle.targetY = target.y;
}

/** Advances the paddle one step towards its target and measures the velocity that results. */
export function stepPaddle(config: PaddleConfig, zone: Zone, paddle: Paddle, dt: number): void {
  paddle.prevX = paddle.x;
  paddle.prevY = paddle.y;
  paddle.prevAngle = paddle.angle;

  const maxTurn = config.maxAngularSpeed * dt;
  const turn = (paddle.targetAngle - paddle.angle) * (1 - Math.exp(-config.angularFollowRate * dt));
  paddle.angle += clamp(turn, -maxTurn, maxTurn);

  const follow = 1 - Math.exp(-config.followRate * dt);
  let dx = (paddle.targetX - paddle.x) * follow;
  let dy = (paddle.targetY - paddle.y) * follow;
  const distance = Math.hypot(dx, dy);
  const maxDistance = config.maxSpeed * dt;
  if (distance > maxDistance) {
    dx *= maxDistance / distance;
    dy *= maxDistance / distance;
  }
  const next = clampToZone(config, zone, paddle.x + dx, paddle.y + dy, paddle.angle);
  paddle.x = next.x;
  paddle.y = next.y;

  paddle.vx = (paddle.x - paddle.prevX) / dt;
  paddle.vy = (paddle.y - paddle.prevY) / dt;
  paddle.omega = (paddle.angle - paddle.prevAngle) / dt;

  const blend = 1 - Math.exp(-dt / config.hitVelocityWindow);
  paddle.hitVx += (paddle.vx - paddle.hitVx) * blend;
  paddle.hitVy += (paddle.vy - paddle.hitVy) * blend;
  paddle.hitOmega += (paddle.omega - paddle.hitOmega) * blend;
}
