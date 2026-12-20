import { playerIdentity } from '@tiltball/config';
import type { GameHost, HostSnapshot, SeatSnapshot } from '../host/GameHost.ts';
import { QrCode } from './QrCode.tsx';

/** Where players join. One ready player can start alone; a second turns it into a match. */
export function Lobby({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  const { pairing, seats, canStart } = snapshot;
  const readyCount = seats.filter((s) => s.status === 'ready').length;
  const hasRoom = seats.some((s) => s.status === 'open' || s.status === 'lost');
  const usesMouse = seats.some((s) => s.byMouse);
  // With a certificate of our own, or none at all, the game runs on a computer nearby, not on the internet.
  const needsSameNetwork = pairing !== null && (pairing.certificateUrl !== null || !pairing.secure);

  if (snapshot.serverFull) {
    return (
      <div className="panel">
        <h1>Server is full</h1>
        <p>Too many games are open. Close one and reload this page.</p>
      </div>
    );
  }
  if (!pairing) {
    return (
      <div className="panel" role="status">
        <p>Connecting to the game server…</p>
      </div>
    );
  }
  return (
    <div className={`panel lobby ${readyCount > 0 ? 'high' : ''}`}>
      <div className="lobby-main">
        {hasRoom && <QrCode text={pairing.controllerUrl} label="QR code that opens the controller on a phone" />}
        <div className="lobby-side">
          <h1>{['Your phone is the paddle', 'Play solo, or wait for a rival', 'Ready for a match'][readyCount]}</h1>
          <p>
            {
              [
                'Scan the code with your phone’s camera.' +
                  (needsSameNetwork ? ' It needs to be on the same Wi-Fi as this screen.' : ''),
                'A second player can scan the same code to join.',
                'Don’t let the ball fall on your side. First to ' + host.engine.config.versus.pointsToWin + ' points wins.',
              ][readyCount]
            }
          </p>
          <ul className="seats">
            {seats.map((seat) => (
              <Seat key={seat.id} seat={seat} />
            ))}
          </ul>
          {usesMouse && (
            <p className="controls">
              Move the mouse to steer. <strong>Click to hit</strong> as the ball lands. Tilt with <kbd>←</kbd>{' '}
              <kbd>→</kbd> or the wheel. Pause with <kbd>P</kbd>.
            </p>
          )}
          {readyCount > 0 && (
            <button className="primary" disabled={!canStart} onClick={() => host.proceed()}>
              {readyCount > 1 ? 'Start match' : 'Play solo'}
            </button>
          )}
        </div>
      </div>
      {!pairing.secure && (
        <p className="warning">
          No HTTPS available, so phones can’t use their tilt sensor. See the README for how to set it up.
        </p>
      )}
      <footer>
        {hasRoom && pairing.certificateUrl && (
          <details>
            <summary>First time with this phone? Trust the certificate</summary>
            <div className="certificate">
              <QrCode text={pairing.certificateUrl} label="QR code that downloads the certificate" />
              <ol>
                <li>Scan this code with an iPhone, open it in Safari and allow the download.</li>
                <li>In Settings, tap Profile Downloaded, then Install.</li>
                <li>
                  In Settings → General → About → Certificate Trust Settings, switch on Tiltball local development CA.
                </li>
              </ol>
            </div>
          </details>
        )}
        {usesMouse ? (
          <button className="link" onClick={() => host.setMouse(false)}>
            Stop using mouse and keyboard
          </button>
        ) : (
          hasRoom && (
            <button className="link" onClick={() => host.setMouse(true)}>
              {readyCount > 0 ? 'Join with mouse and keyboard' : 'No phone at hand? Use mouse and keyboard'}
            </button>
          )
        )}
      </footer>
    </div>
  );
}

const STATUS_TEXT = {
  open: 'Open. Scan to join',
  calibrating: 'Setting up on the phone',
  ready: 'Ready',
  lost: 'Disconnected. Reopen the page or scan again',
};

function Seat({ seat }: { seat: SeatSnapshot }) {
  const { name, color } = playerIdentity(seat.id);
  return (
    <li className={`seat ${seat.status}`} style={{ '--player': color } as React.CSSProperties}>
      <strong>{name}</strong>
      <span>{seat.byMouse ? 'Mouse and keyboard' : STATUS_TEXT[seat.status]}</span>
    </li>
  );
}
