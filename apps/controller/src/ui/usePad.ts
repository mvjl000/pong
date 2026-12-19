import { useEffect, useRef } from 'react';
import { toControls } from '../input/facing.ts';
import { facing } from '../input/watchFacing.ts';

/** A finger on a pad, positioned as the player sees it even when the controls are turned. */
export interface PadTouch {
  id: number;
  x: number;
  y: number;
  time: number;
}

export interface PadHandlers {
  down?(touch: PadTouch): void;
  move?(touch: PadTouch): void;
  up?(touch: PadTouch): void;
  cancel?(touch: PadTouch): void;
}

function toTouch(event: PointerEvent): PadTouch {
  const page = { width: innerWidth, height: innerHeight };
  const { x, y } = toControls(facing.get().turn, event.clientX, event.clientY, page);
  return { id: event.pointerId, x, y, time: event.timeStamp };
}

/**
 * Raw touch input on an element. Each pad captures its own fingers, so both thumbs work
 * independently, and browser gestures such as scrolling never start from it.
 */
export function usePad<T extends HTMLElement>(handlers: PadHandlers) {
  const element = useRef<T>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    const pad = element.current;
    if (!pad) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    pad.addEventListener(
      'pointerdown',
      (event) => {
        pad.setPointerCapture(event.pointerId);
        latest.current.down?.(toTouch(event));
      },
      { signal },
    );
    pad.addEventListener('pointermove', (event) => latest.current.move?.(toTouch(event)), { signal });
    pad.addEventListener('pointerup', (event) => latest.current.up?.(toTouch(event)), { signal });
    pad.addEventListener('pointercancel', (event) => latest.current.cancel?.(toTouch(event)), { signal });
    // Has to be non-passive; React registers touch listeners as passive.
    for (const type of ['touchstart', 'touchmove', 'touchend'] as const) {
      pad.addEventListener(type, (event) => event.preventDefault(), { signal, passive: false });
    }
    pad.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    return () => listeners.abort();
  }, []);

  return element;
}
