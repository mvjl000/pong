import { describe, expect, it } from 'vitest';
import { GameEngine, paddleExtents } from '../src/index.ts';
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

  it('keeps each player in their own zone', () => {
    const engine = new GameEngine({
      players: [
        { id: 'p1', zone: { left: 0, right: 800, top: 0, bottom: 900 } },
        { id: 'p2', zone: { left: 800, right: 1600, top: 0, bottom: 900 } },
      ],
    });
    engine.setPlayerStatus('p1', { connected: true, calibrated: true });
    expect(engine.state.phase).toBe('waiting');
    engine.setPlayerStatus('p2', { connected: true, calibrated: true });
    expect(engine.state.phase).toBe('ready');
    engine.command('p1', { type: 'move', dx: 9999, dy: 0 });
    engine.command('p2', { type: 'move', dx: -9999, dy: 0 });
    for (let i = 0; i < 500; i++) engine.step();
    expect(engine.player('p1')!.paddle.x).toBeCloseTo(695, 0);
    expect(engine.player('p2')!.paddle.x).toBeCloseTo(905, 0);
  });
});
