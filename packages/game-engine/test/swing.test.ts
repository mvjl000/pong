import { describe, expect, it } from 'vitest';
import { Game } from './helpers.ts';

/**
 * Drops a ball that reaches the paddle after 0.4 seconds, with a tap at each of the given
 * times relative to that moment, and returns the game shortly after.
 */
function drop(...taps: number[]): Game {
  const game = new Game((c) => { c.ball.gravity = 0; }).play().placePaddle(800, 800);
  game.placeBall(800, 800 - 9 - 16 - 240, 0, 600);
  let time = -0.4;
  return game.seconds(0.6, () => {
    if (taps.some((tap) => Math.abs(tap - time) < 0.002)) game.engine.command('p1', { type: 'swing' });
    time += 1 / 240;
  });
}
const hits = (game: Game) => game.events.flatMap((e) => (e.type === 'paddle-hit' ? [e.timed] : []));

describe('timed hits', () => {
  it('barely bounces without a tap', () => {
    const game = drop();
    expect(hits(game)).toEqual([false]);
    expect(game.ball.vy).toBeLessThan(0);
    expect(-game.ball.vy).toBeLessThan(150);
  });

  it('returns the ball at full speed when tapped at the right moment', () => {
    for (const tap of [-0.15, -0.05, -0.01]) {
      const game = drop(tap);
      expect(hits(game)).toEqual([true]);
      expect(-game.ball.vy).toBeGreaterThanOrEqual(600);
    }
  });

  it('forgives a tap that comes slightly late', () => {
    const late = drop(0.05);
    expect(hits(late)).toEqual([false, true]);
    expect(late.ball.vy).toBeCloseTo(drop(-0.05).ball.vy);
  });

  it('does not count taps that are too early or too late', () => {
    expect(hits(drop(-0.25))).toEqual([false]);
    expect(hits(drop(0.12))).toEqual([false]);
  });

  it('makes a missed swing cost time, so hammering is no substitute for timing', () => {
    // The second tap would have been perfect on its own.
    expect(hits(drop(-0.3, -0.05))).toEqual([false]);
    const game = drop(-0.05);
    expect(game.paddle.recovery).toBe(0);
  });

  it('ignores taps outside play', () => {
    const game = new Game().connect();
    game.engine.start();
    game.engine.command('p1', { type: 'swing' });
    expect(game.paddle.swing).toBe(0);
  });

  it('does not let a quick push stand in for a tap', () => {
    const push = (tap: boolean) => {
      const game = new Game().play().placePaddle(800, 800).placeBall(800, 770, 0, 0).steps(5);
      if (tap) game.engine.command('p1', { type: 'swing' });
      game.seconds(0.2, () => game.engine.command('p1', { type: 'move', dx: 0, dy: -8 }));
      return Math.min(...game.events.map(() => game.ball.vy));
    };
    expect(push(false)).toBeGreaterThanOrEqual(-350);
    expect(push(true)).toBeLessThan(-600);
  });

  it('can hit a ball that is being carried', () => {
    const game = new Game().play().placePaddle(800, 800).placeBall(800, 770, 0, 0);
    const lift = () => game.engine.command('p1', { type: 'move', dx: 0, dy: -2 });
    game.seconds(0.15, lift);
    expect(game.paddle.cooldown).toBeGreaterThan(0);
    game.engine.command('p1', { type: 'swing' });
    game.seconds(0.05, lift);
    expect(hits(game)).toEqual([false, true]);
    expect(game.ball.vy).toBeLessThan(-600);
  });

  it('holds an untimed ball for three touches, then lets it slip through', () => {
    const balance = () => new Game().play().placePaddle(800, 700).placeBall(800, 600, 0, 300);
    const lost = balance().seconds(6);
    expect(hits(lost)).toEqual([false, false, false]);
    expect(lost.engine.state.phase).toBe('gameover');
    expect(lost.count('paddle-broke')).toBe(1);
    expect(lost.engine.state.gaveWay).toBe('p1');

    const saved = balance();
    while (saved.paddle.ghost === 0) saved.steps(1);
    saved.engine.command('p1', { type: 'swing' });
    saved.seconds(1);
    expect(hits(saved)).toEqual([false, false, false, true]);
    expect(saved.ball.y).toBeLessThan(500);
    expect(saved.paddle.softTouches).toBe(0);
    expect(saved.paddle.broken).toBe(false);
    // Losing the ball later is no longer the broken paddle's fault.
    saved.placeBall(200, 880, 0, 600).seconds(0.5);
    expect(saved.engine.state).toMatchObject({ phase: 'gameover', gaveWay: null });
  });

  it('never weakens the paddle for missed taps alone', () => {
    const game = drop(-0.39);
    expect(hits(game)).toEqual([false]);
    expect(game.paddle.softTouches).toBe(1);
    expect(game.paddle.ghost).toBe(0);
  });

  it('counts a landing once, however much the hand trembles', () => {
    const game = new Game().play().placePaddle(800, 700).placeBall(800, 300, 0, 500);
    while (hits(game).length === 0) game.steps(1);
    // The ball has just left when the paddle bumps into it again.
    game.seconds(0.05);
    game.seconds(0.1, () => game.engine.command('p1', { type: 'move', dx: 0, dy: -400 / 240 }));
    expect(hits(game)).toEqual([false, false]);
    expect(game.paddle.softTouches).toBe(1);
  });

  it('starts counting afresh once the ball has bounced off a solid floor', () => {
    const game = new Game().play().placePaddle(300, 700).placeBall(800, 800, 0, 600);
    game.paddle.softTouches = 3;
    game.player.activeBonus = { kind: 'floor', ticksLeft: 999, totalTicks: 999 };
    game.seconds(0.3);
    expect(game.count('wall-hit')).toBe(1);
    expect(game.paddle.softTouches).toBe(0);
  });
});
