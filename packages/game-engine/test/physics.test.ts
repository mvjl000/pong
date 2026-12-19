import { describe, expect, it } from 'vitest';
import { overlapRoundedBox, sweepRoundedBox } from '../src/geometry.ts';
import { Game, pureReflection, seeded } from './helpers.ts';
import { startEffect } from '../src/effects.ts';

const DEG = Math.PI / 180;
const speed = (b: { vx: number; vy: number }) => Math.hypot(b.vx, b.vy);

describe('sweepRoundedBox', () => {
  it('finds the first face crossed', () => {
    expect(sweepRoundedBox(0, -100, 0, 100, 50, 10, 10)).toMatchObject({ t: 0.4, nx: 0, ny: -1 });
    expect(sweepRoundedBox(200, 0, -200, 0, 50, 10, 10)).toMatchObject({ t: 0.35, nx: 1, ny: 0 });
  });

  it('hits corners with a diagonal normal', () => {
    const hit = sweepRoundedBox(100, -60, 0, 40, 50, 10, 10)!;
    expect(hit.nx).toBeCloseTo(Math.SQRT1_2);
    expect(hit.ny).toBeCloseTo(-Math.SQRT1_2);
  });

  it('ignores misses and departures', () => {
    expect(sweepRoundedBox(61, -100, 61, 100, 50, 10, 10)).toBeNull();
    expect(sweepRoundedBox(0, -25, 0, -100, 50, 10, 10)).toBeNull();
  });

  it('agrees with the overlap test about where the outline is', () => {
    const random = seeded(3);
    for (let i = 0; i < 2000; i++) {
      const angle = random() * Math.PI * 2;
      const ax = Math.cos(angle) * 200;
      const ay = Math.sin(angle) * 200;
      const bx = (random() - 0.5) * 80;
      const by = (random() - 0.5) * 10;
      const hit = sweepRoundedBox(ax, ay, bx, by, 50, 10, 10)!;
      const x = ax + (bx - ax) * hit.t;
      const y = ay + (by - ay) * hit.t;
      expect(overlapRoundedBox(x + hit.nx * 1e-6, y + hit.ny * 1e-6, 50, 10, 10)).toBeNull();
      expect(overlapRoundedBox(x - hit.nx * 1e-6, y - hit.ny * 1e-6, 50, 10, 10)).not.toBeNull();
    }
  });
});

describe('paddle reflection', () => {
  it('returns a falling ball straight up from a level paddle', () => {
    const game = new Game(pureReflection).play().swingAlways().placePaddle(800, 700).placeBall(800, 600, 0, 500).steps(60);
    expect(game.ball.vx).toBeCloseTo(0);
    expect(game.ball.vy).toBeCloseTo(-500);
    expect(game.count('paddle-hit')).toBe(1);
  });

  it.each([-30, -10, 15, 40])('mirrors the ball about the normal at %i degrees', (degrees) => {
    const game = new Game(pureReflection)
      .play()
      .swingAlways()
      .placePaddle(800, 600, degrees * DEG)
      .placeBall(800, 520, 0, 500)
      .steps(60);
    // Turning a mirror by an angle turns the reflection by twice that angle.
    expect(game.ball.vx).toBeCloseTo(500 * Math.sin(2 * degrees * DEG));
    expect(game.ball.vy).toBeCloseTo(-500 * Math.cos(2 * degrees * DEG));
  });

  it('works from below too', () => {
    const game = new Game(pureReflection).play().swingAlways().placePaddle(800, 400).placeBall(800, 500, 0, -500).steps(60);
    expect(game.ball.vy).toBeCloseTo(500);
  });

  it('bounces off the paddle end and corners', () => {
    const end = new Game(pureReflection).play().swingAlways().placePaddle(800, 500).placeBall(1000, 500, -500, 0).steps(60);
    expect(end.ball.vx).toBeCloseTo(500);
    const corner = new Game(pureReflection).play().swingAlways().placePaddle(800, 500).placeBall(915, 400, 0, 500).steps(60);
    expect(corner.ball.vx).toBeGreaterThan(100);
    expect(speed(corner.ball)).toBeCloseTo(500);
  });

  it('nudges the ball outwards near the paddle ends', () => {
    const vx = (offset: number) =>
      new Game((c) => { pureReflection(c); c.contact.crown = 4 * DEG; })
        .play().swingAlways().placePaddle(800, 700).placeBall(800 + offset, 600, 0, 500).steps(60).ball.vx;
    expect(vx(80)).toBeGreaterThan(10);
    expect(vx(-80)).toBeLessThan(-10);
    expect(vx(0)).toBeCloseTo(0);
  });
});

describe('momentum transfer', () => {
  /** Drops a ball onto a paddle that is moving or turning when they meet. */
  function swing(each: (game: Game) => void): number {
    const game = new Game().play().swingAlways().placePaddle(800, 750).placeBall(800, 500, 0, 700);
    while (game.count('paddle-hit') === 0) game.steps(1, () => each(game));
    return -game.ball.vy;
  }
  const move = (dy: number) => (game: Game) => game.engine.command('p1', { type: 'move', dx: 0, dy });

  it('hits harder when swinging into the ball, softer when giving way', () => {
    const still = swing(() => {});
    expect(swing(move(-5))).toBeGreaterThan(still * 1.5);
    expect(swing(move(0.8))).toBeLessThan(still * 0.9);
  });

  it('transfers rotational speed at the point of contact', () => {
    const hit = (turn: number) => {
      const game = new Game(pureReflection).play().swingAlways().placePaddle(800, 700).placeBall(880, 640, 0, 500);
      while (game.count('paddle-hit') === 0) {
        game.steps(1, () => game.engine.command('p1', { type: 'rotate', angle: game.paddle.targetAngle + turn }));
      }
      return speed(game.ball);
    };
    expect(hit(-0.03)).toBeGreaterThan(hit(0) + 100);
  });

  it('drags the ball sideways a little', () => {
    const game = new Game(pureReflection).play().swingAlways().placePaddle(600, 700).placeBall(700, 640, 0, 500);
    while (game.count('paddle-hit') === 0) {
      game.steps(1, () => game.engine.command('p1', { type: 'move', dx: 4, dy: 0 }));
    }
    expect(game.ball.vx).toBeGreaterThan(50);
  });
});

describe('robustness', () => {
  it('never lets the ball through at maximum closing speed', () => {
    for (let offset = 0; offset < 20; offset++) {
      const game = new Game().play().placePaddle(800, 800).placeBall(800, 300 + offset, 0, 2400);
      while (game.count('paddle-hit') === 0 && game.engine.state.phase === 'playing') {
        game.steps(1, () => game.engine.command('p1', { type: 'move', dx: 0, dy: -50 }));
      }
      expect(game.count('paddle-hit')).toBe(1);
      expect(game.ball.y).toBeLessThan(game.paddle.y);
    }
  });

  it('survives frantic play without overlap, escape or runaway speed', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = seeded(seed);
      const game = new Game(() => {}, seed).play();
      // Half the runs also keep the floor solid, so the ball can get stuck against it.
      if (seed % 2) game.player.effects.floor = { ticksLeft: 1e9, totalTicks: 1e9 };
      const { config, state } = game.engine;
      let tick = 0;
      game.seconds(40, () => {
        if (tick++ % 4 === 0) {
          // Thrash around, every now and then lunging straight at the ball.
          // The paddle keeps growing and shrinking, also right next to the ball.
          if (random() < 0.02) {
            const kind = random() < 0.5 ? 'long' : 'short';
            if (game.player.effects[kind]) delete game.player.effects[kind];
            else startEffect(config, game.player, kind);
          }
          const { targetX, targetY } = game.paddle;
          const lunge = random() < 0.1;
          const dx = lunge ? game.ball.x - targetX : (random() - 0.5) * 500;
          const dy = lunge ? game.ball.y - targetY : (random() - 0.5) * 500;
          game.engine.command('p1', { type: 'move', dx, dy });
          game.engine.command('p1', { type: 'rotate', angle: (random() - 0.5) * 3 });
          if (random() < 0.05) game.engine.command('p1', { type: 'swing' });
        }
        const { ball, paddle } = game;
        const r = config.ball.radius;
        expect(Number.isFinite(ball.x + ball.y + ball.vx + ball.vy)).toBe(true);
        expect(ball.x).toBeGreaterThanOrEqual(r);
        expect(ball.x).toBeLessThanOrEqual(config.arena.width - r);
        expect(ball.y).toBeGreaterThanOrEqual(r);
        if (game.player.effects.floor) expect(ball.y).toBeLessThanOrEqual(config.arena.height - r);
        expect(speed(ball)).toBeLessThanOrEqual(config.ball.maxSpeed + 1);
        if (paddle.ghost === 0) {
          const c = Math.cos(paddle.angle);
          const s = Math.sin(paddle.angle);
          const dx = ball.x - paddle.x;
          const dy = ball.y - paddle.y;
          const overlap = overlapRoundedBox(dx * c + dy * s, dy * c - dx * s, paddle.width / 2, 9, r);
          expect(overlap?.depth ?? 0).toBeLessThan(1);
        }
        // Keep the game going so collisions stay frequent.
        if (ball.y > 860 && !game.player.effects.floor) game.placeBall(800, 300, 300, -900);
      });
      expect(state.phase).toBe('playing');
      expect(game.count('paddle-hit')).toBeGreaterThan(5);
    }
  });

  it('counts one long push as a single hit', () => {
    const game = new Game().play().placePaddle(800, 800).placeBall(800, 700, 0, 0);
    game.steps(30, () => game.engine.command('p1', { type: 'move', dx: 0, dy: -10 }));
    expect(game.count('paddle-hit')).toBe(1);
  });

  it('does not let the player pin the ball against the ceiling', () => {
    const game = new Game().play().placePaddle(800, 60).placeBall(800, 20, 0, 0);
    game.seconds(6, () => game.engine.command('p1', { type: 'move', dx: 0, dy: -50 }));
    expect(game.ball.y).toBeGreaterThan(game.paddle.y);
  });

  it('can always hit a resting ball back up to the ceiling', () => {
    const game = new Game().play().placePaddle(800, 800).placeBall(800, 774, 0, 5).seconds(0.3);
    expect(game.ball.y).toBeGreaterThan(750);
    game.autoSwing = true;
    game.seconds(3);
    expect(game.events.some((e) => e.type === 'wall-hit' && e.y === 0)).toBe(true);
  });

  it('lets excess speed fade back towards cruising speed', () => {
    const game = new Game((c) => { c.ball.gravity = 0; }).play().placePaddle(800, 850).placeBall(800, 300, 2000, 0);
    game.seconds(5);
    expect(speed(game.ball)).toBeLessThan(900);
    expect(speed(game.ball)).toBeGreaterThan(600);
  });
});

describe('walls', () => {
  it.each([
    ['left', 60, 300, -600, 0],
    ['right', 1540, 300, 600, 0],
    ['top', 400, 60, 0, -600],
  ])('bounces off the %s wall', (_name, x, y, vx, vy) => {
    const game = new Game(pureReflection).play().swingAlways().placeBall(x, y, vx, vy).steps(40);
    expect(game.ball.vx).toBeCloseTo(-vx);
    expect(game.ball.vy).toBeCloseTo(-vy);
    expect(game.count('wall-hit')).toBe(1);
  });
});
