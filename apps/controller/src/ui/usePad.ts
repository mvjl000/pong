import { useEffect, useRef } from 'react';

export interface PadHandlers {
  down?(event: PointerEvent): void;
  move?(event: PointerEvent): void;
  up?(event: PointerEvent): void;
  cancel?(event: PointerEvent): void;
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
        latest.current.down?.(event);
      },
      { signal },
    );
    pad.addEventListener('pointermove', (event) => latest.current.move?.(event), { signal });
    pad.addEventListener('pointerup', (event) => latest.current.up?.(event), { signal });
    pad.addEventListener('pointercancel', (event) => latest.current.cancel?.(event), { signal });
    // Has to be non-passive; React registers touch listeners as passive.
    for (const type of ['touchstart', 'touchmove', 'touchend'] as const) {
      pad.addEventListener(type, (event) => event.preventDefault(), { signal, passive: false });
    }
    pad.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    return () => listeners.abort();
  }, []);

  return element;
}
