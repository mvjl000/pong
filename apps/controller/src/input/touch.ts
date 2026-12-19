/**
 * Follows a single finger and reports how far it moved. Further fingers on the same pad are
 * ignored, and lifting and repositioning never counts as movement.
 */
export class DragTracker {
  #pointer: number | null = null;
  #x = 0;
  #y = 0;

  down(id: number, x: number, y: number): boolean {
    if (this.#pointer !== null) return false;
    this.#pointer = id;
    this.#x = x;
    this.#y = y;
    return true;
  }

  move(id: number, x: number, y: number): { dx: number; dy: number } | null {
    if (id !== this.#pointer) return null;
    const movement = { dx: x - this.#x, dy: y - this.#y };
    this.#x = x;
    this.#y = y;
    return movement;
  }

  up(id: number): void {
    if (id === this.#pointer) this.#pointer = null;
  }
}

/** Tells a tap from a drag or a resting thumb: it must be short and stay in place. */
export class TapDetector {
  readonly #maxDuration: number;
  readonly #maxTravel: number;
  #start: { id: number; x: number; y: number; time: number } | null = null;

  constructor({ maxDurationMs, maxTravelPx }: { maxDurationMs: number; maxTravelPx: number }) {
    this.#maxDuration = maxDurationMs;
    this.#maxTravel = maxTravelPx;
  }

  down(id: number, x: number, y: number, time: number): void {
    this.#start ??= { id, x, y, time };
  }

  move(id: number, x: number, y: number): void {
    const start = this.#start;
    if (start?.id !== id) return;
    // Straying too far even once makes it a drag, including when it returns.
    if (Math.hypot(x - start.x, y - start.y) > this.#maxTravel) start.time = -Infinity;
  }

  /** Returns true if this was a tap. */
  up(id: number, x: number, y: number, time: number): boolean {
    this.move(id, x, y);
    const start = this.#start;
    if (start?.id !== id) return false;
    this.#start = null;
    return time - start.time <= this.#maxDuration;
  }

  cancel(id: number): void {
    if (this.#start?.id === id) this.#start = null;
  }
}
