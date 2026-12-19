import { type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react';
import { facing } from '../input/watchFacing.ts';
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
  const { turn } = useSyncExternalStore(facing.subscribe, facing.get);
  useWakeLock();

  const { error } = snapshot;
  if (error) {
    const { title, text, retry } = ERRORS[error];
    return (
      <Message title={title} text={text}>
        {retry && <button onClick={() => controller.join()}>Try again</button>}
      </Message>
    );
  }
  return (
    <div className={`controls ${turn === 0 ? '' : turn > 0 ? 'turned-right' : 'turned-left'}`}>
      {snapshot.connection === 'connecting' ? (
        <Message title="Connecting…" text="Looking for your game." />
      ) : snapshot.calibrated ? (
        <PlayScreen controller={controller} snapshot={snapshot} />
      ) : (
        <Setup controller={controller} snapshot={snapshot} canFlip={turn === 0} />
      )}
    </div>
  );
}

function Setup({
  controller,
  snapshot,
  canFlip,
}: {
  controller: Controller;
  snapshot: ControllerSnapshot;
  /** The browser turns along with the phone, so tilting may flip it. */
  canFlip: boolean;
}) {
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
          {canFlip && (
            <p className="tip">Tip: switch on rotation lock, so that tilting can’t flip the screen.</p>
          )}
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
