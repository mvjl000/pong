import { describe, expect, it } from 'vitest';
import type { EffectKind } from '../src/types.ts';
import { startEffect } from '../src/effects.ts';
import { isHarmful } from '../src/index.ts';
import { Game } from './helpers.ts';

/** A game where the ball hovers out of the way and no bubbles appear on their own. */
function quietGame(): Game {
  const game = new Game((c) => {
    c.ball.gravity = 0;
    c.effect.firstSpawnSeconds = [999, 999];
  }).play();
  return game.placePaddle(800, 800).placeBall(800, 100, 0, 0);
}

function addBubble(game: Game, x: number, y: number, kind: EffectKind = 'floor'): void {
  game.engine.state.bubbles.push({ id: 99, kind, x, y, ageTicks: 0, lifeTicks: 2400 });
}

describe('bubbles', () => {
  it('appear on schedule, clear of the ball, and vanish unless collected', () => {
    const game = new Game((c) => { c.ball.gravity = 0; }).play().placePaddle(100, 880).placeBall(800, 450, 0, 0);
    game.seconds(6.1);
    expect(game.count('effect-spawned')).toBe(1);
    const bubble = game.engine.state.bubbles[0]!;
    expect(Math.hypot(bubble.x - 800, bubble.y - 450)).toBeGreaterThanOrEqual(220);
    game.seconds(10);
    expect(game.engine.state.bubbles.some((b) => b.id === bubble.id)).toBe(false);
    expect(game.count('effect-collected')).toBe(0);
  });

  it('go to the last player who hit the ball, without deflecting it', () => {
    const game = quietGame().placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p1';
    addBubble(game, 600, 310);
    game.seconds(0.5);
    expect(game.player.effects.floor).toBeDefined();
    expect(game.ball.vy).toBe(0);
    expect(game.ball.vx).toBeCloseTo(600);
  });

  it('cannot be collected before anyone has hit the ball', () => {
    const game = quietGame().placeBall(400, 300, 600, 0);
    addBubble(game, 600, 300);
    game.seconds(0.5);
    expect(game.player.effects).toEqual({});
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
    expect(game.player.effects.floor).toBeDefined();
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
    expect(game.player.effects.floor).toBeDefined();
    game.steps(1);
    expect(game.player.effects).toEqual({});
    expect(game.count('effect-expired')).toBe(1);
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
    expect(game.player.effects.floor?.ticksLeft).toBe(3 * 240);
  });

  it('starts over when another one is collected', () => {
    const game = withFloor().seconds(4).placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p1';
    addBubble(game, 450, 300);
    game.steps(1);
    expect(game.player.effects.floor?.ticksLeft).toBe(5 * 240);
  });
});

const collect = (game: Game, kind: EffectKind) => {
  game.placeBall(400, 300, 600, 0);
  game.ball.lastHitBy = 'p1';
  addBubble(game, 450, 300, kind);
  return game.steps(1).placeBall(800, 100, 0, 0);
};

describe('long paddle', () => {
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
    expect(Object.keys(game.player.effects).sort()).toEqual(['floor', 'long']);
    game.seconds(3);
    expect(Object.keys(game.player.effects)).toEqual(['long']);
  });

  it('is gone in the next game', () => {
    const game = collect(quietGame(), 'long').seconds(1).placeBall(200, 880, 0, 600).seconds(0.5);
    expect(game.engine.restart()).toBe(true);
    expect(game.player.effects).toEqual({});
    expect(game.paddle.width).toBe(210);
  });
});

describe('short paddle', () => {
  it('halves the paddle for ten seconds, then lets it grow back', () => {
    const game = collect(quietGame(), 'short').seconds(0.5);
    expect(game.paddle.width).toBe(105);
    game.seconds(10);
    expect(game.paddle.width).toBe(210);
  });

  it('lets the ball fall past where the paddle used to be', () => {
    const game = collect(quietGame(), 'short').seconds(0.5).placeBall(800 + 85, 700, 0, 500).seconds(0.2);
    expect(game.count('paddle-hit')).toBe(0);
  });

  it('only affects the player who hit the ball last', () => {
    const game = quietGame();
    expect(isHarmful('short')).toBe(true);
    expect(isHarmful('long') || isHarmful('floor')).toBe(false);
    collect(game, 'short').seconds(0.5);
    expect(game.rival.effects).toEqual({});
    expect(game.rival.paddle.width).toBe(210);
  });
});

describe('effects on the same thing', () => {
  it.each([
    { first: 'long', second: 'short', width: 105 },
    { first: 'short', second: 'long', width: 315 },
  ] as const)('replace each other: $first, then $second', ({ first, second, width }) => {
    const game = collect(quietGame(), first).seconds(5);
    collect(game, second).seconds(0.7);
    expect(Object.keys(game.player.effects)).toEqual([second]);
    expect(game.paddle.width).toBe(width);
    // The new one gets its full time, and the old one does not come back after it.
    game.seconds(9);
    expect(game.paddle.width).toBe(width);
    game.seconds(1);
    expect(game.player.effects).toEqual({});
    expect(game.paddle.width).toBe(210);
  });

  it('leave effects on other things alone', () => {
    const game = collect(quietGame(), 'floor').seconds(1);
    collect(game, 'long').seconds(1);
    collect(game, 'short').seconds(1);
    expect(Object.keys(game.player.effects).sort()).toEqual(['floor', 'short']);
    expect(game.player.effects.floor?.ticksLeft).toBeLessThan(2.1 * 240);
  });

  it('do not reach across to the other player', () => {
    const game = collect(quietGame(), 'long');
    startEffect(game.engine.config, game.rival, 'short');
    expect(Object.keys(game.player.effects)).toEqual(['long']);
    expect(Object.keys(game.rival.effects)).toEqual(['short']);
  });
});
