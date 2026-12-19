import { createGameConfig, type GameConfig } from '@tiltball/config';
import { GameEngine } from '../src/index.ts';
import type { Ball, GameEvent, Paddle } from '../src/types.ts';

/** Small deterministic random number generator. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Game {
  /** Times every hit perfectly, for tests about anything other than timing. */
  autoSwing = false;
  readonly engine: GameEngine;
  readonly events: GameEvent[] = [];

  constructor(tweak: (config: GameConfig) => void = () => {}, seed = 1) {
    const config = createGameConfig();
    tweak(config);
    this.engine = new GameEngine({ config, random: seeded(seed) });
  }

  get ball(): Ball {
    return this.engine.state.ball;
  }

  get player() {
    return this.engine.state.players[0]!;
  }

  get rival() {
    return this.engine.state.players[1]!;
  }

  get paddle(): Paddle {
    return this.player.paddle;
  }

  connect(): this {
    this.engine.setPlayerStatus('p1', { connected: true, calibrated: true });
    return this;
  }

  /** Adds the second player. */
  connectRival(): this {
    this.engine.setPlayerStatus('p2', { connected: true, calibrated: true });
    return this;
  }

  play(): this {
    this.connect();
    this.engine.start();
    while (this.engine.state.phase === 'countdown') this.engine.step();
    this.engine.drainEvents();
    return this;
  }

  steps(count: number, each: () => void = () => {}): this {
    for (let i = 0; i < count; i++) {
      each();
      if (this.autoSwing) for (const { paddle } of this.engine.state.players) paddle.swing = 1;
      this.engine.step();
      this.events.push(...this.engine.drainEvents());
    }
    return this;
  }

  seconds(seconds: number, each?: () => void): this {
    return this.steps(Math.round(seconds * this.engine.config.simulation.tickRate), each);
  }

  swingAlways(): this {
    this.autoSwing = true;
    return this;
  }

  placeBall(x: number, y: number, vx: number, vy: number): this {
    Object.assign(this.ball, { x, y, vx, vy, prevX: x, prevY: y });
    return this;
  }

  placePaddle(x: number, y: number, angle = 0): this {
    Object.assign(this.paddle, {
      x, y, angle, prevX: x, prevY: y, prevAngle: angle, targetX: x, targetY: y, targetAngle: angle,
      vx: 0, vy: 0, omega: 0, hitVx: 0, hitVy: 0, hitOmega: 0,
    });
    return this;
  }

  count(type: GameEvent['type']): number {
    return this.events.filter((e) => e.type === type).length;
  }
}

/** Turns off gravity, drag and arcade shaping so reflections can be checked exactly. */
export function pureReflection(config: GameConfig): void {
  config.ball.gravity = 0;
  config.ball.excessSpeedDecay = 0;
  config.ball.wallRestitution = 1;
  config.contact.crown = 0;
  config.timedHit.minBounceSpeed = 0;
  config.timedHit.maxExitSpeed = 1e6;
  config.ball.maxSpeed = 1e6;
}
