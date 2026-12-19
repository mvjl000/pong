import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { GameHost, HostSnapshot } from '../host/GameHost.ts';
import { Pairing } from './Pairing.tsx';
import { formatTime } from './time.ts';

export function App({ host }: { host: GameHost }) {
  const snapshot = useSyncExternalStore(host.store.subscribe, host.store.get);
  const stage = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    if (mounted.current || !stage.current) return;
    mounted.current = true;
    void host.mount(stage.current);
  }, [host]);

  const { phase } = snapshot;
  return (
    <div className={`app ${snapshot.controls === 'mouse' && phase === 'playing' ? 'hide-cursor' : ''}`}>
      <header>
        <span className="wordmark">Tiltball</span>
        <ControlStatus host={host} snapshot={snapshot} />
      </header>
      <main>
        {(phase === 'playing' || phase === 'paused') && (
          <div className="timer" aria-hidden="true">
            {formatTime(snapshot.timeMs)}
          </div>
        )}
        <div className="stage" ref={stage} />
        <div className="overlay">
          <Overlay host={host} snapshot={snapshot} />
        </div>
      </main>
    </div>
  );
}

function ControlStatus({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  if (snapshot.controls === 'mouse') {
    return (
      <div className="status">
        <span>Mouse and keyboard</span>
        <button className="link" onClick={() => host.setControls('phone')}>
          Use a phone
        </button>
      </div>
    );
  }
  const label = !snapshot.online
    ? 'Connecting to server'
    : { absent: 'No phone', calibrating: 'Phone calibrating', ready: 'Phone connected', lost: 'Phone lost' }[
        snapshot.phone
      ];
  return (
    <div className="status" role="status">
      <span className={`dot ${snapshot.online ? snapshot.phone : 'lost'}`} />
      {label}
    </div>
  );
}

function Overlay({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  const { phase, controls } = snapshot;
  const byMouse = controls === 'mouse';

  if (snapshot.replaced) {
    return (
      <div className="panel">
        <h1>Open in another tab</h1>
        <p>This game has moved to a newer tab. Close this one, or reload it to take over again.</p>
      </div>
    );
  }
  switch (phase) {
    case 'waiting':
      return <Pairing host={host} snapshot={snapshot} />;
    case 'ready':
      return (
        <div className="panel high">
          <h1>Ready</h1>
          <p>
            Keep the ball from falling out of the bottom.{' '}
            {byMouse
              ? 'Move with the mouse, turn with A and D or the wheel, and click to use a boost.'
              : 'Slide your left thumb to move, tilt the phone to turn.'}
          </p>
          <button className="primary" onClick={() => host.proceed()}>
            Start
          </button>
          <p className="hint">{byMouse ? 'or press Space' : 'or tap Start on the phone'}</p>
        </div>
      );
    case 'countdown':
      return (
        <div className="countdown" key={snapshot.countdown}>
          {snapshot.countdown}
        </div>
      );
    case 'playing':
      return null;
    case 'paused': {
      const phoneMissing = !byMouse && snapshot.phone !== 'ready';
      return (
        <div className="panel">
          <h1>Paused</h1>
          {phoneMissing ? (
            <p role="status">
              {snapshot.phone === 'calibrating'
                ? 'Phone connected. Calibrate it to carry on.'
                : 'Lost the phone. Unlock it and keep the controller page open; it reconnects by itself.'}
            </p>
          ) : (
            <p>{snapshot.pauseReason === 'connection' ? 'The phone is back.' : 'Take your time.'}</p>
          )}
          <div className="actions">
            <button className="primary" disabled={phoneMissing} onClick={() => host.proceed()}>
              Resume
            </button>
            <button disabled={phoneMissing} onClick={() => host.restart()}>
              Start over
            </button>
          </div>
        </div>
      );
    }
    case 'gameover': {
      const phoneMissing = !byMouse && snapshot.phone !== 'ready';
      return (
        <div className="panel">
          <h1>You lasted</h1>
          <p className="result">{formatTime(snapshot.timeMs)}</p>
          <button className="primary" disabled={phoneMissing} onClick={() => host.proceed()}>
            Play again
          </button>
          <p className="hint" role="status">
            {phoneMissing
              ? 'Waiting for the phone to reconnect'
              : byMouse
                ? 'or press Space'
                : 'or tap Play again on the phone'}
          </p>
        </div>
      );
    }
  }
}
