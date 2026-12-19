import { describe, expect, it } from 'vitest';
import type { BonusKind } from '../src/types.ts';
import { Game } from './helpers.ts';

/** A game where the ball hovers out of the way and no bubbles appear on their own. */
function quietGame(): Game {
  const game = new Game((c) => {
    c.ball.gravity = 0;
    c.bonus.firstSpawnSeconds = [999, 999];
  }).play();
  return game.placePaddle(800, 800).placeBall(800, 100, 0, 0);
}

function addBubble(game: Game, x: number, y: number, kind: BonusKind = 'floor'): void {
  game.engine.state.bubbles.push({ id: 99, kind, x, y, ageTicks: 0, lifeTicks: 2400 });
}

describe('bubbles', () => {
  it('appear on schedule, clear of the ball, and vanish unless collected', () => {
    const game = new Game((c) => { c.ball.gravity = 0; }).play().placePaddle(100, 880).placeBall(800, 450, 0, 0);
    game.seconds(6.1);
    expect(game.count('bonus-spawned')).toBe(1);
    const bubble = game.engine.state.bubbles[0]!;
    expect(Math.hypot(bubble.x - 800, bubble.y - 450)).toBeGreaterThanOrEqual(220);
    game.seconds(10);
    expect(game.engine.state.bubbles.some((b) => b.id === bubble.id)).toBe(false);
    expect(game.count('bonus-collected')).toBe(0);
  });

  it('go to the last player who hit the ball, without deflecting it', () => {
    const game = quietGame().placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p1';
    addBubble(game, 600, 310);
    game.seconds(0.5);
    expect(game.player.bonuses.floor).toBeDefined();
    expect(game.ball.vy).toBe(0);
    expect(game.ball.vx).toBeCloseTo(600);
  });

  it('cannot be collected before anyone has hit the ball', () => {
    const game = quietGame().placeBall(400, 300, 600, 0);
    addBubble(game, 600, 300);
    game.seconds(0.5);
    expect(game.player.bonuses).toEqual({});
    expect(game.engine.state.bubbles).toHaveLength(1);
  });
});

describe('solid floor', () => {
  /** Collects a bubble, then leaves the ball hovering out of the way. */
  function withFloor(): Game {
    const game = quietGame().placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p1';
    addBubble(game, 450, 300);
    game.steps(1);
    expect(game.player.bonuses.floor).toBeDefined();
    return game.placeBall(800, 100, 0, 0);
  }

  it('starts when collected and bounces the ball like a wall', () => {
    const game = withFloor().placeBall(200, 800, 100, 600).seconds(0.5);
    expect(game.engine.state.phase).toBe('playing');
    expect(game.ball.vx).toBeCloseTo(100);
    expect(game.ball.vy).toBeCloseTo(-600 * game.engine.config.ball.wallRestitution);
    expect(game.events.at(-1)).toMatchObject({ type: 'wall-hit', floorOf: 'p1' });
  });

  it('lasts exactly five seconds of play, then lets the ball fall again', () => {
    const game = withFloor().steps(5 * 240 - 1);
    expect(game.player.bonuses.floor).toBeDefined();
    game.steps(1);
    expect(game.player.bonuses).toEqual({});
    expect(game.count('bonus-expired')).toBe(1);
    game.placeBall(200, 800, 0, 600).seconds(0.5);
    expect(game.engine.state.phase).toBe('gameover');
  });

  it('does not run down while paused or counting down', () => {
    const game = withFloor().seconds(2);
    game.engine.pause();
    game.seconds(10);
    game.engine.resume();
    game.seconds(3);
    expect(game.engine.state.phase).toBe('playing');
    expect(game.player.bonuses.floor?.ticksLeft).toBe(3 * 240);
  });

  it('starts over when another one is collected', () => {
    const game = withFloor().seconds(4).placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p1';
    addBubble(game, 450, 300);
    game.steps(1);
    expect(game.player.bonuses.floor?.ticksLeft).toBe(5 * 240);
  });
});

describe('long paddle', () => {
  const collect = (game: Game, kind: BonusKind) => {
    game.placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p1';
    addBubble(game, 450, 300, kind);
    return game.steps(1).placeBall(800, 100, 0, 0);
  };

  it('makes the paddle half as long again for ten seconds, then shrinks it back', () => {
    const game = collect(quietGame(), 'long');
    expect(game.paddle.width).toBeLessThan(215);
    game.seconds(0.5);
    expect(game.paddle.width).toBe(315);
    game.seconds(9.4);
    expect(game.paddle.width).toBe(315);
    game.seconds(1);
    expect(game.paddle.width).toBe(210);
  });

  it('can be hit all the way out to its new ends', () => {
    const touches = (long: boolean) => {
      const game = quietGame();
      if (long) collect(game, 'long').seconds(0.5);
      game.placeBall(800 + 145, 700, 0, 500).seconds(0.2);
      return game.count('paddle-hit');
    };
    expect(touches(false)).toBe(0);
    expect(touches(true)).toBe(1);
  });

  it('keeps the longer paddle inside its zone when it grows against a wall', () => {
    const game = quietGame().placePaddle(105, 800);
    collect(game, 'long').seconds(0.5);
    expect(game.paddle.x - game.paddle.width / 2).toBeGreaterThanOrEqual(-0.001);
  });

  it('works alongside a solid floor, each on its own clock', () => {
    const game = collect(quietGame(), 'floor').seconds(2);
    collect(game, 'long').seconds(1);
    expect(Object.keys(game.player.bonuses).sort()).toEqual(['floor', 'long']);
    game.seconds(3);
    expect(Object.keys(game.player.bonuses)).toEqual(['long']);
  });

  it('is gone in the next game', () => {
    const game = collect(quietGame(), 'long').seconds(1).placeBall(200, 880, 0, 600).seconds(0.5);
    expect(game.engine.restart()).toBe(true);
    expect(game.player.bonuses).toEqual({});
    expect(game.paddle.width).toBe(210);
  });
});
