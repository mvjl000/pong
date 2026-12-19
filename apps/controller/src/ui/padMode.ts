import { playerIdentity } from '@tiltball/config';
import type { ActionName, StateMessage } from '@tiltball/protocol';

/** What the right-hand pad shows, and what tapping it does. */
export type PadMode =
  | { kind: 'action'; name: ActionName; title: string; note?: string }
  /** Pressing hits the ball; a press counts, not a tap, because timing is everything. */
  | { kind: 'swing'; title: string; note: string; urgent: boolean }
  | { kind: 'idle'; title: string; note?: string };

export function padMode(
  game: StateMessage | null,
  { isOnline, touchOnly, rivalId }: { isOnline: boolean; touchOnly: boolean; rivalId: string },
): PadMode {
  if (!isOnline || !game) return { kind: 'idle', title: 'Hold on', note: 'Reconnecting' };
  const rival = playerIdentity(rivalId).name;
  const isLobby = game.phase === 'waiting' || game.phase === 'ready';

  if (!isLobby && game.phase !== 'gameover' && !game.inGame) {
    return { kind: 'idle', title: 'Game in progress', note: 'You can join the next one' };
  }
  switch (game.phase) {
    case 'waiting':
    case 'ready':
      if (game.rival === 'calibrating') return { kind: 'idle', title: 'Almost there', note: `${rival} is setting up` };
      if (game.phase === 'waiting') return { kind: 'idle', title: 'One moment' };
      return game.rival === 'ready'
        ? { kind: 'action', name: 'start', title: 'Start match', note: `against ${rival}` }
        : { kind: 'action', name: 'start', title: 'Play solo', note: 'or wait for a second player to scan' };
    case 'countdown':
      if (game.lastPoint) return { kind: 'idle', title: game.lastPoint === 'you' ? 'Your point' : `${rival}’s point` };
      return { kind: 'idle', title: 'Get ready', note: 'Tap here just as the ball lands' };
    case 'playing':
      if (game.lastChance) return { kind: 'swing', title: 'Hit now!', note: 'The paddle is about to give way', urgent: true };
      return { kind: 'swing', urgent: false, title: 'Hit', note: touchOnly ? 'Tap as it lands, drag to turn' : 'Tap as the ball lands' };
    case 'paused':
      return game.mode === 'versus' && game.rival !== 'ready'
        ? { kind: 'idle', title: 'Paused', note: `Waiting for ${rival}` }
        : { kind: 'action', name: 'resume', title: 'Resume', note: 'Paused' };
    case 'gameover': {
      const result = !game.inGame ? undefined : describeResult(game);
      if (game.rival === 'calibrating') return { kind: 'idle', title: result ?? 'Almost there', note: `${rival} is setting up` };
      const nextMode = game.rival === 'ready' ? 'versus' : 'solo';
      const title = game.inGame && nextMode === game.mode ? 'Play again' : nextMode === 'versus' ? 'Start match' : 'Play solo';
      return { kind: 'action', name: 'restart', title, note: result };
    }
  }
}

function describeResult({ mode, winner, score, time }: StateMessage): string {
  if (mode === 'versus') return `You ${winner === 'you' ? 'won' : 'lost'} ${score.you} : ${score.rival}`;
  // Rounded down, like the time on the desktop.
  return `${(Math.floor(time / 100) / 10).toFixed(1)} seconds`;
}
