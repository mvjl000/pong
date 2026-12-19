/** Loudness from 0 to 1. Sounds play on the desktop only. */
export const SOUND = {
  master: 0.7,
  paddleHit: 0.8,
  wallHit: 0.45,
  ballLost: 0.7,
  bonusCollected: 0.6,
  /** The same sound never repeats faster than this, so a trapped ball doesn't buzz. */
  minGapMs: 45,
};
