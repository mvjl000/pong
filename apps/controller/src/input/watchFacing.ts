import { Store } from '@tiltball/client';
import { type Facing, nextFacing } from './facing.ts';

const portrait = matchMedia('(orientation: portrait)');

function screenAngle(): number {
  // `window.orientation` covers iOS before 16.4.
  return screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
}

/** Which way the controls face right now. */
export const facing = new Store<Facing>(nextFacing(90, portrait.matches, screenAngle()));

function update(): void {
  facing.set(nextFacing(facing.get().sideways, portrait.matches, screenAngle()));
}

// The page's shape and the screen's angle don't change at the same moment, nor in a fixed order.
portrait.addEventListener('change', update);
screen.orientation?.addEventListener?.('change', update);
window.addEventListener('orientationchange', update);
window.addEventListener('resize', update);
