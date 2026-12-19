import { describe, expect, it } from 'vitest';
import type { StateMessage } from '@tiltball/protocol';
import { padMode } from '../src/ui/padMode.ts';

const floor = { kind: 'floor', remaining: 3000, duration: 5000 };
const base: StateMessage = {
  t: 'state', phase: 'ready', mode: 'solo', inGame: true, rival: 'open', score: { you: 0, rival: 0 },
  lastPoint: null, winner: null, time: 12_390, lastChance: false, effects: [],
};
const mode = (changes: Partial<StateMessage>) =>
  padMode({ ...base, ...changes }, { isOnline: true, touchOnly: false, rivalId: 'p2' });

describe('padMode', () => {
  it('offers solo play while alone, and a match once a rival is ready', () => {
    expect(mode({})).toMatchObject({ name: 'start', title: 'Play solo' });
    expect(mode({ phase: 'waiting', rival: 'calibrating' })).toMatchObject({ kind: 'idle', note: 'Player 2 is setting up' });
    expect(mode({ rival: 'ready', mode: 'versus' })).toMatchObject({ name: 'start', title: 'Start match' });
  });

  it('keeps a latecomer waiting, then lets them start the next game', () => {
    expect(mode({ phase: 'playing', inGame: false, effects: [floor] })).toMatchObject({ kind: 'idle', title: 'Game in progress' });
    expect(mode({ phase: 'paused', inGame: false })).toMatchObject({ kind: 'idle' });
    expect(mode({ phase: 'gameover', inGame: false, rival: 'ready' })).toMatchObject({ name: 'restart', title: 'Start match' });
  });

  it('is the hit button during play, with or without an effect', () => {
    expect(mode({ phase: 'playing' })).toMatchObject({ kind: 'swing' });
    expect(mode({ phase: 'playing', effects: [floor] })).toMatchObject({ kind: 'swing' });
    expect(mode({ phase: 'countdown' })).toMatchObject({ kind: 'idle' });
  });

  it('warns while the paddle is about to give way, but only during play', () => {
    expect(mode({ phase: 'playing' })).toMatchObject({ title: 'Hit', urgent: false });
    expect(mode({ phase: 'playing', lastChance: true })).toMatchObject({ title: 'Hit now!', urgent: true });
    expect(mode({ phase: 'paused', lastChance: true })).toMatchObject({ name: 'resume' });
  });

  it('only resumes a match when both are back', () => {
    expect(mode({ phase: 'paused', mode: 'versus', rival: 'lost' })).toMatchObject({ kind: 'idle' });
    expect(mode({ phase: 'paused', mode: 'versus', rival: 'ready' })).toMatchObject({ name: 'resume' });
    expect(mode({ phase: 'paused', rival: 'calibrating' })).toMatchObject({ name: 'resume' });
  });

  it('reports the result from the player’s own side', () => {
    const score = { you: 3, rival: 5 };
    expect(mode({ phase: 'gameover', mode: 'versus', rival: 'ready', winner: 'rival', score })).toMatchObject({
      title: 'Play again', note: 'You lost 3 : 5',
    });
    expect(mode({ phase: 'gameover' })).toMatchObject({ title: 'Play again', note: '12.3 seconds' });
    expect(mode({ phase: 'gameover', mode: 'versus', rival: 'lost', winner: 'you', score })).toMatchObject({ title: 'Play solo' });
  });
});
