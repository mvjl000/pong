import { useEffect, useRef } from 'react';

/** Runs a callback every animation frame, for visuals too fast-moving for React state. */
export function useFrame(callback: () => void): void {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => {
    let handle = 0;
    const run = () => {
      latest.current();
      handle = requestAnimationFrame(run);
    };
    run();
    return () => cancelAnimationFrame(handle);
  }, []);
}
