import { describe, expect, it } from 'vitest';
import { paddleExtents } from '../src/index.ts';
import { Game } from './helpers.ts';

describe('arena constraints', () => {
  it.each([0, 0.6, Math.PI / 2, -1.1])('keeps the whole paddle inside at angle %f', (angle) => {
    const game = new Game().connect();
    const { arena, paddle: size } = game.engine.config;
    const extents = paddleExtents(size, angle);
    game.engine.command('p1', { type: 'rotate', angle });
    for (const [dx, dy] of [[-9999, -9999], [9999, 9999]] as const) {
      game.engine.command('p1', { type: 'move', dx, dy });
      game.seconds(3);
      expect(game.paddle.x).toBeCloseTo(dx < 0 ? extents.x : arena.width - extents.x, 1);
      expect(game.paddle.y).toBeCloseTo(dy < 0 ? extents.y : arena.height - extents.y, 1);
    }
  });

  it('pushes the paddle inwards when it turns next to a wall', () => {
    const game = new Game().connect();
    game.engine.command('p1', { type: 'move', dx: 0, dy: 9999 });
    game.seconds(2);
    game.engine.command('p1', { type: 'rotate', angle: 1.2 });
    game.seconds(2, () => {
      const { y, angle } = game.paddle;
      expect(y + paddleExtents(game.engine.config.paddle, angle).y).toBeLessThanOrEqual(900.001);
    });
  });

  it('responds at once after being dragged far past a wall', () => {
    const game = new Game().connect();
    game.engine.command('p1', { type: 'move', dx: 99999, dy: 0 });
    game.seconds(2);
    const atWall = game.paddle.x;
    game.engine.command('p1', { type: 'move', dx: -100, dy: 0 });
    game.seconds(0.5);
    expect(atWall - game.paddle.x).toBeCloseTo(100, 0);
  });

  it('limits paddle speed', () => {
    const game = new Game().connect();
    game.engine.command('p1', { type: 'move', dx: 700, dy: -500 });
    game.steps(100, () => {
      expect(Math.hypot(game.paddle.vx, game.paddle.vy)).toBeLessThanOrEqual(2400.001);
    });
  });

  it('keeps each player in their own half', () => {
    const game = new Game().connect().connectRival();
    game.engine.command('p1', { type: 'move', dx: 9999, dy: 0 });
    game.engine.command('p2', { type: 'move', dx: -9999, dy: 0 });
    game.seconds(2);
    expect(game.paddle.x).toBeCloseTo(695, 0);
    expect(game.rival.paddle.x).toBeCloseTo(905, 0);
  });
});
