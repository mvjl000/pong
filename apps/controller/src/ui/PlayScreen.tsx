import { CONTROLLER_INPUT, playerIdentity, PLAYERS } from '@tiltball/config';
import { type CSSProperties, useRef, useState } from 'react';
import type { EffectState } from '@tiltball/protocol';
import { DragTracker, TapDetector } from '../input/touch.ts';
import type { Controller, ControllerSnapshot } from '../session/Controller.ts';
import { padMode } from './padMode.ts';
import { Settings } from './Settings.tsx';
import { useFrame } from './useFrame.ts';
import { usePad } from './usePad.ts';

interface Props {
  controller: Controller;
  snapshot: ControllerSnapshot;
}

export function PlayScreen({ controller, snapshot }: Props) {
  const [showSettings, setShowSettings] = useState(false);
  const { game, connection, hostConnected, touchOnly } = snapshot;
  const isOnline = connection === 'joined' && hostConnected;
  const { name, color } = playerIdentity(snapshot.player);
  const status = connection !== 'joined' ? 'Reconnecting…' : hostConnected ? name : 'Waiting for the computer…';
  const isVersus = game?.mode === 'versus' && game.inGame;
  const canLeave = game?.inGame && (game.phase === 'paused' || game.phase === 'gameover');

  // The same colours as on the desktop, where an effect shows its owner in a match.
  const colors = isVersus ? { '--player': color, '--effect': color } : { '--player': 'var(--light)' };

  return (
    <div className="play" style={colors as CSSProperties}>
      <div className="bar">
        <span className="status" role="status">
          <span className={`dot ${isOnline ? 'on' : ''}`} />
          {status}
          {isOnline && isVersus && (
            <span className="side">
              {snapshot.player === PLAYERS[0]!.id ? 'left' : 'right'}
              {game.phase !== 'waiting' && game.phase !== 'ready' && ` · ${game.score.you} : ${game.score.rival}`}
            </span>
          )}
        </span>
        <button onClick={() => controller.calibrate()}>{touchOnly ? 'Level paddle' : 'Calibrate'}</button>
        {canLeave ? (
          <button onClick={() => controller.act('lobby')}>Lobby</button>
        ) : (
          <button disabled={game?.phase !== 'playing' || !game.inGame} onClick={() => controller.act('pause')}>
            Pause
          </button>
        )}
        <button
          onClick={() => {
            controller.act('pause');
            setShowSettings(true);
          }}
        >
          Settings
        </button>
      </div>
      <MovePad controller={controller} effects={game?.effects ?? []} />
      <ActionPad controller={controller} snapshot={snapshot} isOnline={isOnline} />
      {showSettings && (
        <Settings controller={controller} settings={snapshot.settings} onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

const EFFECTS: Record<string, { name: string; isHarmful?: boolean }> = {
  floor: { name: 'Solid floor' },
  long: { name: 'Long paddle' },
  short: { name: 'Short paddle', isHarmful: true },
  flip: { name: 'Flipped', isHarmful: true },
};

/** Fills the pad and drains like a tank. Counts down on its own between updates from the desktop. */
function EffectTimer({ controller, kind }: { controller: Controller; kind: string }) {
  const fill = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLElement>(null);
  useFrame(() => {
    const { game, gameAt } = controller.store.get();
    const effect = game?.effects.find((b) => b.kind === kind);
    if (!effect || !fill.current || !text.current) return;
    const elapsed = game?.phase === 'playing' ? performance.now() - gameAt : 0;
    const remaining = Math.max(0, effect.remaining - elapsed);
    fill.current.style.transform = `translateY(${(1 - remaining / effect.duration) * 100}%)`;
    // Flickers at the end, in step with the desktop.
    fill.current.style.opacity = remaining < 1500 ? `${0.6 + 0.4 * Math.cos(remaining * 0.014)}` : '1';
    text.current.textContent = (remaining / 1000).toFixed(1);
  });
  return (
    <div className={`effect ${EFFECTS[kind]?.isHarmful ? 'harmful' : ''}`}>
      <div ref={fill} className="fill" />
      <div className="effect-label">
        {EFFECTS[kind]?.name ?? 'Effect'}
        <b ref={text} />
      </div>
    </div>
  );
}

function MovePad({ controller, effects }: { controller: Controller; effects: EffectState[] }) {
  const [drag] = useState(() => new DragTracker());
  const [isTouched, setTouched] = useState(false);
  const paddle = useRef<HTMLDivElement>(null);
  const isFlipped = effects.some((e) => e.kind === 'flip');

  const release = (event: PointerEvent) => {
    drag.up(event.pointerId);
    setTouched(false);
  };
  const pad = usePad<HTMLDivElement>({
    down: (event) => {
      if (drag.down(event.pointerId, event.clientX, event.clientY)) setTouched(true);
    },
    move: (event) => {
      const movement = drag.move(event.pointerId, event.clientX, event.clientY);
      if (movement) controller.move(movement.dx, movement.dy);
    },
    up: release,
    cancel: release,
  });
  useFrame(() => {
    if (paddle.current) paddle.current.style.transform = `rotate(${controller.angle}rad)`;
  });

  return (
    <div ref={pad} className={`pad move ${isFlipped ? 'flipped' : ''} ${isTouched ? 'touched' : ''}`}>
      <div ref={paddle} className={`paddle ${effects.map((e) => e.kind).join(' ')}`} />
      <span className="label">{isFlipped ? 'Left is right!' : 'Slide to move'}</span>
    </div>
  );
}

function ActionPad({ controller, snapshot, isOnline }: Props & { isOnline: boolean }) {
  const [tap] = useState(() => new TapDetector(CONTROLLER_INPUT.tap));
  const [drag] = useState(() => new DragTracker());
  const [isTouched, setTouched] = useState(false);
  const mode = padMode(snapshot.game, {
    isOnline,
    touchOnly: snapshot.touchOnly,
    rivalId: PLAYERS.find((p) => p.id !== snapshot.player)!.id,
  });
  const effects = mode.kind === 'swing' ? (snapshot.game?.effects ?? []) : [];

  const pad = usePad<HTMLDivElement>({
    down: (event) => {
      if (mode.kind === 'swing') controller.act('swing');
      // The end of a swing must not press whatever the pad has turned into since.
      else tap.down(event.pointerId, event.clientX, event.clientY, event.timeStamp);
      drag.down(event.pointerId, event.clientX, event.clientY);
      setTouched(true);
    },
    move: (event) => {
      tap.move(event.pointerId, event.clientX, event.clientY);
      const movement = drag.move(event.pointerId, event.clientX, event.clientY);
      if (movement) controller.turn(movement.dx);
    },
    up: (event) => {
      drag.up(event.pointerId);
      setTouched(false);
      if (!tap.up(event.pointerId, event.clientX, event.clientY, event.timeStamp)) return;
      if (mode.kind === 'action') controller.act(mode.name);
    },
    cancel: (event) => {
      drag.up(event.pointerId);
      tap.cancel(event.pointerId);
      setTouched(false);
    },
  });

  return (
    <div ref={pad} className={`pad action ${mode.kind} ${mode.kind === 'swing' && mode.urgent ? 'urgent' : ''} ${isTouched ? 'touched' : ''}`} role="button">
      {effects.length > 0 && (
        <div className="effects">
          {effects.map(({ kind }) => (
            <EffectTimer key={kind} controller={controller} kind={kind} />
          ))}
        </div>
      )}
      <strong>{mode.title}</strong>
      {mode.note && <span>{mode.note}</span>}
    </div>
  );
}
