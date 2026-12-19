/** Loudness from 0 to 1. Sounds play on the desktop only. */
export const SOUND = {
  master: 0.7,
  timedHit: 0.8,
  softHit: 0.55,
  wallHit: 0.45,
  paddleBreak: 0.6,
  ballLost: 0.7,
  effectCollected: 0.6,
  /** The same sound never repeats faster than this, so a trapped ball doesn't buzz. */
  minGapMs: 45,
};
