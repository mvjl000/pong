import type { InputMessage } from '@tiltball/protocol';

/**
 * Turns one phone's input stream into paddle movement. The stream carries running totals,
 * so late or missing messages cost nothing, and a new stream never makes the paddle jump.
 */
export class RemoteInput {
  #last: InputMessage | null = null;

  /** Returns the movement since the previous message, or null if this one is stale. */
  accept(message: InputMessage): { dx: number; dy: number; angle: number } | null {
    const last = this.#last;
    const isNewStream = last?.e !== message.e;
    if (!isNewStream && message.s <= last.s) return null;
    this.#last = message;
    return {
      dx: isNewStream ? 0 : message.x - last.x,
      dy: isNewStream ? 0 : message.y - last.y,
      angle: message.a,
    };
  }
}
