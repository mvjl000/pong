export interface OneEuroOptions {
  minCutoff: number;
  beta: number;
  derivativeCutoff: number;
}

const smoothing = (cutoff: number, seconds: number) => 1 - Math.exp(-2 * Math.PI * cutoff * seconds);

/**
 * Smooths heavily while the signal is still and hardly at all while it moves quickly,
 * which removes sensor jitter without adding noticeable lag. (Casiez et al., CHI 2012)
 */
export class OneEuroFilter {
  readonly #options: OneEuroOptions;
  #value: number | null = null;
  #speed = 0;
  #time = 0;

  constructor(options: OneEuroOptions) {
    this.#options = options;
  }

  next(value: number, timeMs: number): number {
    const seconds = (timeMs - this.#time) / 1000;
    // After a gap the old value says nothing about the new one.
    if (this.#value === null || seconds > 0.5 || seconds < 0) {
      this.#value = value;
      this.#speed = 0;
      this.#time = timeMs;
      return value;
    }
    if (seconds === 0) return this.#value;
    const { minCutoff, beta, derivativeCutoff } = this.#options;
    const speed = (value - this.#value) / seconds;
    this.#speed += (speed - this.#speed) * smoothing(derivativeCutoff, seconds);
    this.#value += (value - this.#value) * smoothing(minCutoff + beta * Math.abs(this.#speed), seconds);
    this.#time = timeMs;
    return this.#value;
  }

  reset(): void {
    this.#value = null;
  }
}
