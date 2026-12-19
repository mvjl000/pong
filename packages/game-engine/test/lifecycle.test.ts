import { describe, expect, it } from 'vitest';
import { Game } from './helpers.ts';

const phase = (game: Game) => game.engine.state.phase;

describe('game lifecycle', () => {
  it('becomes ready only once the player is connected and calibrated', () => {
    const { engine } = new Game();
    expect(engine.start()).toBe(false);
    engine.setPlayerStatus('p1', { calibrated: true });
    expect(engine.state.phase).toBe('waiting');
    engine.setPlayerStatus('p1', { connected: true });
    expect(engine.state.phase).toBe('waiting');
    engine.setPlayerStatus('p1', { calibrated: true });
    expect(engine.state.phase).toBe('ready');
    engine.setPlayerStatus('p1', { connected: false });
    expect(engine.state.phase).toBe('waiting');
  });

  it('counts down for three seconds before play', () => {
    const game = new Game().connect();
    game.engine.start();
    game.steps(3 * 240 - 1);
    expect(phase(game)).toBe('countdown');
    expect(game.engine.survivalSeconds).toBe(0);
    game.steps(1);
    expect(phase(game)).toBe('playing');
  });

  it('measures survival time, excluding pauses', () => {
    const game = new Game((c) => { c.ball.gravity = 0; }).play().placeBall(800, 100, 0, 0);
    game.seconds(2);
    game.engine.pause();
    game.seconds(5);
    game.engine.resume();
    game.seconds(3);
    game.seconds(1.5);
    expect(game.engine.survivalSeconds).toBeCloseTo(3.5);
  });

  it('ends when the ball has fully left through the bottom', () => {
    const game = new Game().play().placePaddle(200, 200).placeBall(800, 880, 0, 600);
    game.steps(8);
    expect(phase(game)).toBe('playing');
    game.seconds(0.5);
    expect(phase(game)).toBe('gameover');
    const time = game.engine.survivalSeconds;
    expect(time).toBeGreaterThan(0);
    game.seconds(2);
    expect(game.engine.survivalSeconds).toBe(time);
  });

  it('restarts with a clean slate and the same player', () => {
    const game = new Game().play().placePaddle(200, 200).placeBall(800, 880, 0, 600);
    game.seconds(1);
    game.player.activeBonus = { kind: 'floor', ticksLeft: 500, totalTicks: 1200 };
    expect(game.engine.restart()).toBe(true);
    expect(phase(game)).toBe('countdown');
    expect(game.engine.survivalSeconds).toBe(0);
    expect(game.player.activeBonus).toBeNull();
    expect(game.ball.y).toBe(230);
  });

  it('pauses on connection loss and resumes only after the player returns', () => {
    const game = new Game().play();
    game.seconds(0.3);
    const { x, y } = game.ball;
    game.engine.setPlayerStatus('p1', { connected: false });
    expect(game.engine.state).toMatchObject({ phase: 'paused', pauseReason: 'connection' });
    expect(game.engine.resume()).toBe(false);
    game.engine.command('p1', { type: 'move', dx: 500, dy: 0 });
    game.engine.setPlayerStatus('p1', { connected: true, calibrated: true });
    expect(phase(game)).toBe('paused');
    expect(game.engine.resume()).toBe(true);
    game.seconds(2);
    expect(game.ball).toMatchObject({ x, y });
    expect(game.paddle.x).toBe(800);
  });

  it('stays on game over when the phone drops, and needs it back to restart', () => {
    const game = new Game().play().placePaddle(200, 200).placeBall(800, 880, 0, 600).seconds(1);
    game.engine.setPlayerStatus('p1', { connected: false });
    expect(phase(game)).toBe('gameover');
    expect(game.engine.restart()).toBe(false);
    game.connect();
    expect(game.engine.restart()).toBe(true);
  });
});
