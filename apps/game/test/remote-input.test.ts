import { describe, expect, it } from 'vitest';
import { RemoteInput } from '../src/input/RemoteInput.ts';
import { formatTime } from '../src/ui/time.ts';

const message = (e: number, s: number, x: number, y = 0, a = 0) => ({ t: 'input', e, s, x, y, a }) as const;

describe('RemoteInput', () => {
  it('reports movement between messages', () => {
    const input = new RemoteInput();
    expect(input.accept(message(1, 1, 50))).toMatchObject({ dx: 0 });
    expect(input.accept(message(1, 2, 80, -5, 0.3))).toEqual({ dx: 30, dy: -5, angle: 0.3 });
  });

  it('loses no movement when messages go missing', () => {
    const input = new RemoteInput();
    input.accept(message(1, 1, 0));
    expect(input.accept(message(1, 9, 120))).toMatchObject({ dx: 120 });
  });

  it('drops stale and repeated messages', () => {
    const input = new RemoteInput();
    input.accept(message(1, 5, 100));
    expect(input.accept(message(1, 4, 60))).toBeNull();
    expect(input.accept(message(1, 5, 100))).toBeNull();
    expect(input.accept(message(1, 6, 110))).toMatchObject({ dx: 10 });
  });

  it('does not jump when the phone reconnects with a new stream', () => {
    const input = new RemoteInput();
    input.accept(message(1, 5, 900));
    expect(input.accept(message(2, 1, 0))).toMatchObject({ dx: 0, dy: 0 });
    expect(input.accept(message(2, 2, 15))).toMatchObject({ dx: 15 });
  });
});

describe('formatTime', () => {
  it.each([[0, '0:00.0'], [9_999, '0:09.9'], [65_340, '1:05.3'], [600_000, '10:00.0']])('formats %i ms', (ms, text) => {
    expect(formatTime(ms)).toBe(text);
  });
});
