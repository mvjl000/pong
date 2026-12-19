import { CONTROLLER_INPUT, playerIdentity, PLAYERS } from '@tiltball/config';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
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

  return (
    <div className="play" style={{ '--player': isVersus ? color : 'var(--light)' } as CSSProperties}>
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
      <MovePad controller={controller} />
      <ActionPad controller={controller} snapshot={snapshot} isOnline={isOnline} />
      {showSettings && (
        <Settings controller={controller} settings={snapshot.settings} onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

function MovePad({ controller }: { controller: Controller }) {
  const [drag] = useState(() => new DragTracker());
  const [isTouched, setTouched] = useState(false);
  const paddle = useRef<HTMLDivElement>(null);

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
    <div ref={pad} className={`pad move ${isTouched ? 'touched' : ''}`}>
      <div ref={paddle} className="paddle" />
      <span className="label">Slide to move</span>
    </div>
  );
}

function ActionPad({ controller, snapshot, isOnline }: Props & { isOnline: boolean }) {
  const [tap] = useState(() => new TapDetector(CONTROLLER_INPUT.tap));
  const [drag] = useState(() => new DragTracker());
  const [isTouched, setTouched] = useState(false);
  const fill = useRef<HTMLDivElement>(null);
  const seconds = useRef<HTMLElement>(null);
  const mode = padMode(snapshot.game, {
    isOnline,
    touchOnly: snapshot.touchOnly,
    rivalId: PLAYERS.find((p) => p.id !== snapshot.player)!.id,
  });
  const hasExpired = useJustExpired(snapshot);

  const pad = usePad<HTMLDivElement>({
    down: (event) => {
      tap.down(event.pointerId, event.clientX, event.clientY, event.timeStamp);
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
      else if (mode.kind === 'boost-ready') controller.act('boost');
    },
    cancel: (event) => {
      drag.up(event.pointerId);
      tap.cancel(event.pointerId);
      setTouched(false);
    },
  });

  useFrame(() => {
    const { game, gameAt } = controller.store.get();
    if (!game?.active || !fill.current || !seconds.current) return;
    const elapsed = game.phase === 'playing' ? performance.now() - gameAt : 0;
    const remaining = Math.max(0, game.remaining - elapsed);
    fill.current.style.transform = `scaleY(${remaining / game.duration})`;
    seconds.current.textContent = (remaining / 1000).toFixed(1);
  });

  return (
    <div ref={pad} className={`pad action ${mode.kind} ${isTouched ? 'touched' : ''}`} role="button">
      {mode.kind === 'boost-active' && (
        <>
          <div ref={fill} className="fill" />
          <strong ref={seconds} className="seconds" />
          <span>Boost active</span>
        </>
      )}
      {mode.kind === 'boost-ready' && (
        <>
          <strong>Boost</strong>
          <span>Tap to use</span>
        </>
      )}
      {(mode.kind === 'action' || mode.kind === 'idle') && (
        <>
          <strong>{mode.kind === 'idle' && hasExpired ? 'Boost over' : mode.title}</strong>
          {mode.note && <span>{mode.note}</span>}
        </>
      )}
    </div>
  );
}

/** True for a moment after a boost runs out. */
function useJustExpired({ game }: ControllerSnapshot): boolean {
  const [expired, setExpired] = useState(false);
  const isActive = Boolean(game?.active);
  const wasActive = useRef(false);
  useEffect(() => {
    const ended = wasActive.current && !isActive;
    wasActive.current = isActive;
    if (!ended) return;
    setExpired(true);
    const timer = setTimeout(() => setExpired(false), 1200);
    return () => {
      clearTimeout(timer);
      setExpired(false);
    };
  }, [isActive]);
  return expired;
}
