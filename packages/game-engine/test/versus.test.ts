import { describe, expect, it } from 'vitest';
import { overlapRoundedBox } from '../src/geometry.ts';
import { Game, seeded } from './helpers.ts';

const phase = (game: Game) => game.engine.state.phase;
const match = (seed?: number) => new Game(() => {}, seed).connect().connectRival().play();
/** Sends the ball out of the bottom at x, with both paddles out of the way. */
function drop(game: Game, x: number): void {
  while (phase(game) !== 'playing') game.steps(1);
  for (const { paddle, zone } of game.engine.participants) {
    Object.assign(paddle, { targetX: (zone.left + zone.right) / 2, targetY: 100, y: 100 });
  }
  game.placeBall(x, 905, 0, 800).steps(10);
}

describe('lobby', () => {
  it('lets a single player start alone with the whole arena', () => {
    const game = new Game().connect();
    expect(phase(game)).toBe('ready');
    expect(game.engine.state.mode).toBe('solo');
    expect(game.player.zone).toMatchObject({ left: 0, right: 1600 });
    expect(game.engine.start()).toBe(true);
  });

  it('splits the arena when a second player is ready', () => {
    const game = new Game().connect().connectRival();
    expect(game.engine.state.mode).toBe('versus');
    expect(game.player.zone).toMatchObject({ left: 0, right: 800 });
    expect(game.rival.zone).toMatchObject({ left: 800, right: 1600 });
    expect(game.paddle.x).toBe(400);
  });

  it('waits for a second player who is still calibrating', () => {
    const game = new Game().connect();
    game.engine.setPlayerStatus('p2', { connected: true });
    expect(phase(game)).toBe('waiting');
    expect(game.engine.start()).toBe(false);
    game.engine.setPlayerStatus('p2', { connected: false });
    expect(phase(game)).toBe('ready');
    expect(game.engine.state.mode).toBe('solo');
  });

  it('lets whoever stays play alone', () => {
    const game = new Game().connect().connectRival();
    game.engine.setPlayerStatus('p1', { connected: false });
    expect(game.engine.participants.map((p) => p.id)).toEqual(['p2']);
    expect(game.rival.zone).toMatchObject({ left: 0, right: 1600 });
    expect(game.engine.start()).toBe(true);
  });
});

describe('joining late', () => {
  it('does not disturb a solo game, and takes part in the next one', () => {
    const game = new Game().play();
    game.engine.setPlayerStatus('p2', { connected: true });
    game.connectRival();
    expect(phase(game)).toBe('playing');
    expect(game.rival.inGame).toBe(false);
    game.engine.setPlayerStatus('p2', { connected: false });
    expect(phase(game)).toBe('playing');
    game.connectRival();

    drop(game, 800);
    expect(phase(game)).toBe('gameover');
    expect(game.engine.state.mode).toBe('solo');
    game.engine.start();
    expect(game.engine.state.mode).toBe('versus');
    expect(game.engine.participants).toHaveLength(2);
  });
});

describe('match', () => {
  it('gives the point to the other side and serves again', () => {
    const game = match();
    drop(game, 300);
    expect([game.player.score, game.rival.score]).toEqual([0, 1]);
    expect(phase(game)).toBe('countdown');
    expect(game.engine.state.lastPoint).toBe('p2');
    expect(game.ball.x).toBe(800);
    game.seconds(2);
    expect(phase(game)).toBe('playing');
    drop(game, 1300);
    expect([game.player.score, game.rival.score]).toEqual([1, 1]);
  });

  it('ends when someone reaches five points, and can be replayed', () => {
    const game = match();
    for (let i = 0; i < 5; i++) {
      expect(phase(game)).not.toBe('gameover');
      drop(game, 1200);
    }
    expect(phase(game)).toBe('gameover');
    expect(game.engine.state.winner).toBe('p1');
    expect(game.engine.start()).toBe(true);
    expect(game.engine.state).toMatchObject({ winner: null, lastPoint: null, mode: 'versus' });
    expect(game.player.score).toBe(0);
  });

  it('serves to each side in turn, and within reach', () => {
    const game = match();
    const sides: number[] = [];
    for (let i = 0; i < 4; i++) {
      while (phase(game) !== 'playing') game.steps(1);
      sides.push(Math.sign(game.ball.vx));
      drop(game, i % 2 ? 300 : 1300);
    }
    expect(sides[0]).not.toBe(0);
    expect(sides).toEqual([sides[0], -sides[0]!, sides[0], -sides[0]!]);
  });

  it('gives a solid floor only to the player who hit the ball last', () => {
    const game = match().placeBall(400, 300, 600, 0);
    game.ball.lastHitBy = 'p2';
    game.engine.state.bubbles.push({ id: 9, kind: 'floor', x: 500, y: 300, ageTicks: 0, lifeTicks: 999 });
    game.seconds(0.2);
    expect(game.rival.activeBonus?.kind).toBe('floor');
    expect(game.player.activeBonus).toBeNull();

    game.placeBall(1300, 800, 0, 600).seconds(0.3);
    expect(game.ball.vy).toBeLessThan(0);
    expect(game.events.findLast((e) => e.type === 'wall-hit')).toMatchObject({ floorOf: 'p2', y: 900 });
    drop(game, 300);
    expect(game.rival.score).toBe(1);
  });

  it('keeps the floor solid right up to the middle', () => {
    for (const [x, bounces] of [[799, false], [801, true]] as const) {
      const game = match();
      game.rival.activeBonus = { kind: 'floor', ticksLeft: 999, totalTicks: 999 };
      game.placeBall(x, 800, 0, 600).seconds(0.3);
      expect(game.count('ball-lost')).toBe(bounces ? 0 : 1);
    }
  });

  it('does not run a bonus down between points', () => {
    const game = match();
    game.player.activeBonus = { kind: 'floor', ticksLeft: 900, totalTicks: 1200 };
    drop(game, 1300);
    const left = game.player.activeBonus!.ticksLeft;
    game.seconds(1);
    expect(phase(game)).toBe('countdown');
    expect(game.player.activeBonus!.ticksLeft).toBe(left);
  });

  it('pauses when either player drops out, until both are back', () => {
    const game = match();
    game.engine.setPlayerStatus('p2', { connected: false });
    expect(game.engine.state).toMatchObject({ phase: 'paused', pauseReason: 'connection', mode: 'versus' });
    expect(game.engine.resume()).toBe(false);
    expect(game.engine.restart()).toBe(false);
    game.connectRival();
    expect(game.engine.resume()).toBe(true);
  });

  it('can be abandoned, leaving the remaining player free to play alone', () => {
    const game = match();
    drop(game, 300);
    game.engine.setPlayerStatus('p2', { connected: false });
    expect(game.engine.returnToLobby()).toBe(true);
    expect(game.engine.state).toMatchObject({ phase: 'ready', mode: 'solo' });
    expect(game.rival.score).toBe(0);
    expect(game.engine.start()).toBe(true);
  });

  it('cannot be left while the ball is in play', () => {
    expect(match().engine.returnToLobby()).toBe(false);
  });

  it('survives both players pressing the ball between them', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const random = seeded(seed);
      const game = match(seed);
      const { config } = game.engine;
      game.seconds(20, () => {
        if (phase(game) === 'playing') {
          const { ball } = game;
          if (ball.y > 840) game.placeBall(800, 450, 0, 0);
          // Both lunge for the ball, upright, with some noise.
          for (const { id, paddle } of game.engine.participants) {
            game.engine.command(id, {
              type: 'move',
              dx: ball.x - paddle.targetX,
              dy: ball.y - paddle.targetY + (random() - 0.5) * 60,
            });
            game.engine.command(id, { type: 'rotate', angle: 1.5 + (random() - 0.5) * 0.4 });
          }
        }
      });
      const { ball } = game;
      expect(Number.isFinite(ball.x + ball.y)).toBe(true);
      expect(Math.hypot(ball.vx, ball.vy)).toBeLessThanOrEqual(config.ball.maxSpeed + 1);
      for (const { paddle } of game.engine.participants) {
        if (paddle.ghost > 0) continue;
        const c = Math.cos(paddle.angle);
        const s = Math.sin(paddle.angle);
        const dx = ball.x - paddle.x;
        const dy = ball.y - paddle.y;
        expect(overlapRoundedBox(dx * c + dy * s, dy * c - dx * s, 105, 9, 16)?.depth ?? 0).toBeLessThan(1);
      }
    }
  });

  it('says when a point was lost because the paddle gave way', () => {
    const game = match();
    const { x, y } = game.paddle;
    game.placeBall(x, y - 100, 0, 300);
    while (game.count('ball-lost') === 0) game.steps(1);
    expect(game.engine.state).toMatchObject({ lastPoint: 'p2', gaveWay: 'p1' });
    while (phase(game) !== 'playing') game.steps(1);
    drop(game, 300);
    expect(game.engine.state.gaveWay).toBeNull();
  });
});
