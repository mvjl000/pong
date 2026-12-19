import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Controller, ControllerSnapshot } from '../session/Controller.ts';
import { PlayScreen } from './PlayScreen.tsx';
import { useFrame } from './useFrame.ts';

const ERRORS: Record<NonNullable<ControllerSnapshot['error']>, { title: string; text: string; retry?: boolean }> = {
  'no-session': { title: 'No game yet', text: 'Open Tiltball on your computer and scan the code it shows.' },
  'session-not-found': {
    title: 'Game not found',
    text: 'It may have been closed. Scan the code on your computer again; if it is just reloading, this page reconnects.',
  },
  'session-full': {
    title: 'Both places are taken',
    text: 'Close the controller on one of the other phones, then try again.',
    retry: true,
  },
  replaced: { title: 'Open in another tab', text: 'The controller is running in a newer tab. You can close this one.' },
  'server-full': { title: 'Server is full', text: 'Too many games are open. Try again later.', retry: true },
};

export function App({ controller }: { controller: Controller }) {
  const snapshot = useSyncExternalStore(controller.store.subscribe, controller.store.get);
  const isPortrait = useMediaQuery('(orientation: portrait)');
  useWakeLock();
  useEffect(() => controller.setSuspended(isPortrait), [controller, isPortrait]);

  const { error } = snapshot;
  if (error) {
    const { title, text, retry } = ERRORS[error];
    return (
      <Message title={title} text={text}>
        {retry && <button onClick={() => controller.join()}>Try again</button>}
      </Message>
    );
  }
  if (isPortrait) {
    return (
      <Message
        title="Turn your phone sideways"
        text="If the screen doesn’t follow, switch off rotation lock in Control Centre."
      >
        <div className="rotate-hint" aria-hidden="true" />
      </Message>
    );
  }
  if (snapshot.connection === 'connecting') return <Message title="Connecting…" text="Looking for your game." />;
  if (!snapshot.calibrated) return <Setup controller={controller} snapshot={snapshot} />;
  return <PlayScreen controller={controller} snapshot={snapshot} />;
}

function Setup({ controller, snapshot }: { controller: Controller; snapshot: ControllerSnapshot }) {
  const level = useRef<HTMLDivElement>(null);
  useFrame(() => {
    if (level.current) level.current.style.transform = `rotate(${controller.rawTilt}rad)`;
  });

  switch (snapshot.tilt) {
    case 'off':
    case 'requesting':
      return (
        <Message title="Tilt to turn the paddle" text="Your phone needs your permission to share how it is tilted.">
          <button
            className="primary"
            disabled={snapshot.tilt === 'requesting'}
            onClick={() => void controller.enableTilt()}
          >
            Allow motion access
          </button>
        </Message>
      );
    case 'on':
      return (
        <Message title="Get comfortable" text="Hold the phone the way you want to play. That position becomes level.">
          <div className="level" aria-hidden="true">
            <div ref={level} />
          </div>
          <button className="primary" onClick={() => controller.calibrate()}>
            Calibrate
          </button>
        </Message>
      );
    case 'denied':
    case 'unavailable':
      return (
        <Message
          title={snapshot.tilt === 'denied' ? 'Motion access is off' : 'No tilt sensor found'}
          text={
            snapshot.tilt === 'denied'
              ? 'You can play without it: drag on the right side to turn the paddle. If trying again doesn’t ask for permission, close Safari completely and scan the code again.'
              : window.isSecureContext
                ? 'You can still play: drag on the right side to turn the paddle.'
                : 'Phones only share it over HTTPS. You can still play: drag on the right side to turn the paddle.'
          }
        >
          <div className="row">
            <button className="primary" onClick={() => controller.useTouchOnly()}>
              Play with touch only
            </button>
            <button onClick={() => void controller.enableTilt()}>Try again</button>
          </div>
        </Message>
      );
  }
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="message" role="status">
      <h1>{title}</h1>
      <p>{text}</p>
      {children}
    </div>
  );
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Tilting alone doesn't count as using the phone, so keep the screen from locking. */
function useWakeLock(): void {
  useEffect(() => {
    const request = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    // Some browsers only grant it after a touch.
    document.addEventListener('pointerup', request, { once: true });
    return () => {
      document.removeEventListener('visibilitychange', request);
      document.removeEventListener('pointerup', request);
    };
  }, []);
}
