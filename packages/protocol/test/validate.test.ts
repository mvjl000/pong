import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../src/validate.ts';

const parse = (value: unknown) => parseClientMessage(JSON.stringify(value));

describe('parseClientMessage', () => {
  it('accepts valid input and strips unknown fields', () => {
    expect(parse({ t: 'input', e: 1, s: 2, x: 3, y: 4, a: 0.5, player: 'p2' })).toEqual({
      t: 'input', e: 1, s: 2, x: 3, y: 4, a: 0.5,
    });
  });

  it.each([
    'not json',
    'null',
    '[]',
    '{"t":"unknown"}',
    '{"t":"input","e":1,"s":2,"x":"3","y":4,"a":0}',
    '{"t":"input","e":1,"s":2,"x":1e999,"y":4,"a":0}',
    '{"t":"action","name":"explode"}',
    '{"t":"controller.hello"}',
    '{"t":"controller.hello","session":"../../etc"}',
    '{"t":"to-player","player":"p1","message":{"t":"state","phase":"nope"}}',
  ])('rejects %s', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });
});
