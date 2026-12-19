import { describe, expect, it } from 'vitest';
import { DragTracker, TapDetector } from '../src/input/touch.ts';

describe('DragTracker', () => {
  it('does not jump when the finger is lifted and put down elsewhere', () => {
    const drag = new DragTracker();
    drag.down(1, 10, 10);
    expect(drag.move(1, 15, 8)).toEqual({ dx: 5, dy: -2 });
    drag.up(1);
    drag.down(2, 300, 200);
    expect(drag.move(2, 301, 200)).toEqual({ dx: 1, dy: 0 });
  });

  it('ignores a second finger', () => {
    const drag = new DragTracker();
    drag.down(1, 0, 0);
    expect(drag.down(2, 100, 100)).toBe(false);
    expect(drag.move(2, 150, 150)).toBeNull();
    drag.up(2);
    expect(drag.move(1, 4, 0)).toEqual({ dx: 4, dy: 0 });
  });
});

describe('TapDetector', () => {
  const create = () => new TapDetector({ maxDurationMs: 300, maxTravelPx: 14 });

  it('accepts a short touch with a little wobble', () => {
    const tap = create();
    tap.down(1, 50, 50, 1000);
    tap.move(1, 56, 53);
    expect(tap.up(1, 55, 52, 1120)).toBe(true);
  });

  it('rejects drags, even ones that come back', () => {
    const tap = create();
    tap.down(1, 50, 50, 1000);
    tap.move(1, 90, 50);
    tap.move(1, 50, 50);
    expect(tap.up(1, 50, 50, 1100)).toBe(false);
  });

  it('rejects long presses and cancelled touches', () => {
    const tap = create();
    tap.down(1, 50, 50, 1000);
    expect(tap.up(1, 50, 50, 1400)).toBe(false);
    tap.down(2, 50, 50, 2000);
    tap.cancel(2);
    expect(tap.up(2, 50, 50, 2050)).toBe(false);
  });
});
