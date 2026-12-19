import { describe, expect, it } from 'vitest';
import { nextFacing, toControls } from '../src/input/facing.ts';

describe('nextFacing', () => {
  it('leaves the controls alone while the browser is sideways', () => {
    expect(nextFacing(90, false, 90)).toEqual({ turn: 0, angle: 90, sideways: 90 });
    expect(nextFacing(90, false, -90)).toEqual({ turn: 0, angle: 270, sideways: 270 });
  });

  it.each([90, 270] as const)('faces the same way when the browser flips upright, from %i', (angle) => {
    const { sideways } = nextFacing(90, false, angle);
    expect(nextFacing(sideways, true, 0).angle).toBe(angle);
  });

  it('puts the bottom of a locked phone on the right', () => {
    expect(nextFacing(90, true, 0)).toEqual({ turn: 90, angle: 90, sideways: 90 });
  });

  it('remembers the way round when the angle changes before the page does', () => {
    const mid = nextFacing(270, false, 0);
    expect(nextFacing(mid.sideways, true, 0)).toMatchObject({ turn: -90, angle: 270 });
  });
});

describe('toControls', () => {
  const page = { width: 375, height: 700 };
  const move = (turn: 0 | 90 | -90, dx: number, dy: number) => {
    const from = toControls(turn, 100, 200, page);
    const to = toControls(turn, 100 + dx, 200 + dy, page);
    return [to.x - from.x, to.y - from.y];
  };

  it('reads movement the way the player sees it', () => {
    expect(move(0, 10, 0)).toEqual([10, 0]);
    // Bottom of the phone on the right: sliding towards it is to the right.
    expect(move(90, 0, 10)).toEqual([10, 0]);
    expect(move(90, -10, 0)).toEqual([0, 10]);
    // Top of the phone on the right.
    expect(move(-90, 0, -10)).toEqual([10, 0]);
    expect(move(-90, 10, 0)).toEqual([0, 10]);
  });

  it('keeps positions inside the turned controls', () => {
    expect(toControls(90, 375, 0, page)).toEqual({ x: 0, y: 0 });
    expect(toControls(-90, 0, 700, page)).toEqual({ x: 0, y: 0 });
  });
});
