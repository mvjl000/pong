/** Keeping the main screen awake: a TV doesn't notice that people are playing on their phones. */
export const SCREEN = {
  /** Outside of play, the screen may go to sleep once nobody has done anything for this long. */
  idleAwakeMs: 10 * 60_000,
  /** Some TV browsers never answer a wake lock request, so stop waiting after this long. */
  lockTimeoutMs: 2000,
};
