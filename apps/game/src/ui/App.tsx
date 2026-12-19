import { playerIdentity } from '@tiltball/config';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { GameHost, HostSnapshot } from '../host/GameHost.ts';
import { Lobby } from './Lobby.tsx';
import { formatTime } from './time.ts';

const colorOf = (id: string) => ({ '--player': playerIdentity(id).color }) as React.CSSProperties;

export function App({ host }: { host: GameHost }) {
  const snapshot = useSyncExternalStore(host.store.subscribe, host.store.get);
  const stage = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    if (mounted.current || !stage.current) return;
    mounted.current = true;
    void host.mount(stage.current);
  }, [host]);

  const usesMouse = snapshot.seats.some((s) => s.byMouse);
  return (
    <div className={`app ${usesMouse && snapshot.phase === 'playing' ? 'hide-cursor' : ''}`}>
      <header>
        <span className="wordmark">Tiltball</span>
        <div className="header-side">
          <SoundSwitch host={host} status={snapshot.sound} />
          <Status snapshot={snapshot} />
        </div>
      </header>
      <main>
        <Backdrop snapshot={snapshot} />
        <div className="stage" ref={stage} />
        <div className="overlay">
          <Overlay host={host} snapshot={snapshot} />
        </div>
      </main>
    </div>
  );
}

function SoundSwitch({ host, status }: { host: GameHost; status: HostSnapshot['sound'] }) {
  // Pressing the button already lifts the browser's block, so by the time of the click the
  // status has changed. Remember what the player was responding to.
  const wasBlocked = useRef(false);
  const press = () => (wasBlocked.current = status === 'blocked');
  return (
    <button
      className={`link ${status === 'blocked' ? 'attention' : ''}`}
      title="Press M to switch sound on or off"
      onPointerDown={press}
      onKeyDown={press}
      onClick={(event) => {
        if (!wasBlocked.current) host.toggleSound();
        // After a mouse click, give Space back to the game.
        if (event.detail > 0) event.currentTarget.blur();
      }}
    >
      {{ on: 'Sound on', off: 'Sound off', blocked: 'Click anywhere for sound' }[status]}
    </button>
  );
}

function Status({ snapshot }: { snapshot: HostSnapshot }) {
  if (!snapshot.online) {
    return (
      <div className="status" role="status">
        <span className="dot lost" />
        Connecting to server
      </div>
    );
  }
  const text = { open: 'open', calibrating: 'setting up', ready: 'ready', lost: 'disconnected' };
  return (
    <div className="status" role="status">
      {snapshot.seats.map((seat) => (
        <span key={seat.id} className="status-seat">
          <span className={`dot ${seat.status}`} />
          {playerIdentity(seat.id).name} {text[seat.status]}
        </span>
      ))}
    </div>
  );
}

/** The time or score, large but faint behind the play. */
function Backdrop({ snapshot }: { snapshot: HostSnapshot }) {
  const { phase, mode, seats, timeMs } = snapshot;
  const isRunning = phase === 'playing' || phase === 'paused';
  if (mode === 'versus' && (isRunning || phase === 'countdown')) {
    return (
      <div className="backdrop scores" aria-hidden="true">
        {seats.map((seat) => (
          <span key={seat.id} style={colorOf(seat.id)}>
            {seat.score}
          </span>
        ))}
      </div>
    );
  }
  if (mode === 'solo' && isRunning) {
    return (
      <div className="backdrop" aria-hidden="true">
        {formatTime(timeMs)}
      </div>
    );
  }
  return null;
}

function Overlay({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  if (snapshot.replaced) {
    return (
      <div className="panel">
        <h1>Open in another tab</h1>
        <p>This game has moved to a newer tab. Close this one, or reload it to take over again.</p>
      </div>
    );
  }
  switch (snapshot.phase) {
    case 'waiting':
    case 'ready':
      return <Lobby host={host} snapshot={snapshot} />;
    case 'countdown':
      return (
        <div className="countdown">
          <div className="count" key={snapshot.countdown}>
            {snapshot.countdown}
          </div>
          {snapshot.lastPoint && (
            <p style={colorOf(snapshot.lastPoint)}>Point for {playerIdentity(snapshot.lastPoint).name}</p>
          )}
          {snapshot.gaveWay && (
            <p className="reason">{playerIdentity(snapshot.gaveWay).name}’s paddle gave way. Tap as the ball lands.</p>
          )}
        </div>
      );
    case 'playing':
      return null;
    case 'paused':
      return <Paused host={host} snapshot={snapshot} />;
    case 'gameover':
      return <GameOver host={host} snapshot={snapshot} />;
  }
}

function Paused({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  const missing = snapshot.seats.find((s) => s.inGame && s.status !== 'ready');
  const name = missing && playerIdentity(missing.id).name;
  return (
    <div className="panel">
      <h1>Paused</h1>
      <p role="status">
        {missing
          ? missing.status === 'calibrating'
            ? `${name} is back. Calibrate the phone to carry on.`
            : `Lost ${name}’s phone. Unlock it and keep the controller page open; it reconnects by itself.`
          : snapshot.pauseReason === 'connection'
            ? 'Everyone is back.'
            : 'Take your time.'}
      </p>
      <div className="actions">
        <button className="primary" disabled={Boolean(missing)} onClick={() => host.proceed()}>
          Resume
        </button>
        <button disabled={Boolean(missing) || !snapshot.canStart} onClick={() => host.restart()}>
          Start over
        </button>
        <button onClick={() => host.returnToLobby()}>Lobby</button>
      </div>
    </div>
  );
}

function GameOver({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  const { seats, mode, winner, canStart } = snapshot;
  const nextMode = seats.filter((s) => s.status === 'ready').length > 1 ? 'versus' : 'solo';
  const settingUp = seats.find((s) => s.status === 'calibrating');
  const newcomer = seats.find((s) => !s.inGame && s.status === 'ready');

  const hint = settingUp
    ? `${playerIdentity(settingUp.id).name} is setting up`
    : !canStart
      ? 'Waiting for a phone to reconnect'
      : newcomer
        ? `${playerIdentity(newcomer.id).name} has joined`
        : 'or use the phone';
  return (
    <div className="panel">
      {winner ? (
        <>
          <h1 style={colorOf(winner)} className="winner">
            {playerIdentity(winner).name} wins
          </h1>
          <p className="result">
            {seats.map((seat, i) => (
              <span key={seat.id}>
                {i > 0 && ' : '}
                <span style={colorOf(seat.id)} className="winner">
                  {seat.score}
                </span>
              </span>
            ))}
          </p>
        </>
      ) : (
        <>
          <h1>You lasted</h1>
          <p className="result">{formatTime(snapshot.timeMs)}</p>
        </>
      )}
      {snapshot.gaveWay && (
        <p>
          {mode === 'versus' ? `${playerIdentity(snapshot.gaveWay).name}’s paddle` : 'The paddle'} gave way. Tap as the
          ball lands to hit it back.
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={!canStart} onClick={() => host.proceed()}>
          {!canStart || nextMode === mode ? 'Play again' : nextMode === 'versus' ? 'Start match' : 'Play solo'}
        </button>
        <button onClick={() => host.returnToLobby()}>Lobby</button>
      </div>
      <p className="hint" role="status">
        {hint}
      </p>
    </div>
  );
}
