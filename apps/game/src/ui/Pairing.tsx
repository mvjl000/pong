import type { GameHost, HostSnapshot } from '../host/GameHost.ts';
import { QrCode } from './QrCode.tsx';

export function Pairing({ host, snapshot }: { host: GameHost; snapshot: HostSnapshot }) {
  const { pairing, phone } = snapshot;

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
  if (phone === 'calibrating') {
    return (
      <div className="panel" role="status">
        <h1>Phone connected</h1>
        <p>Hold it sideways in both hands, however is comfortable, and follow the steps on its screen.</p>
      </div>
    );
  }
  return (
    <div className="panel pairing">
      <div className="pairing-main">
        <QrCode text={pairing.controllerUrl} label="QR code that opens the controller on your phone" />
        <div>
          <h1>Your phone is the paddle</h1>
          <p>Scan the code with your phone’s camera. Both devices need to be on the same Wi-Fi.</p>
          {phone === 'lost' && <p role="status">The phone disconnected. Reopen the page on it, or scan again.</p>}
          {!pairing.secure && (
            <p className="warning">
              No HTTPS available, so the phone can’t use its tilt sensor. See the README for how to set it up.
            </p>
          )}
          <p className="url">{pairing.controllerUrl}</p>
        </div>
      </div>
      {pairing.certificateUrl && (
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
      <button className="link" onClick={() => host.setControls('mouse')}>
        No phone at hand? Try it with mouse and keyboard
      </button>
    </div>
  );
}
