import {
  ACTIONS,
  type ActionName,
  type ClientMessage,
  type GamePhase,
  type PlayerMessage,
  type StateMessage,
} from './messages.ts';

type Fields = Record<string, unknown>;

const PHASES: readonly GamePhase[] = ['waiting', 'ready', 'countdown', 'playing', 'paused', 'gameover'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const isOptionalId = (v: unknown): v is string | undefined => v === undefined || isId(v);
const isIdOrNull = (v: unknown): v is string | null => v === null || isId(v);

function parseFields(raw: string): Fields | null {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'object' && value !== null ? (value as Fields) : null;
  } catch {
    return null;
  }
}

function toPlayerMessage(m: Fields): PlayerMessage | null {
  switch (m.t) {
    case 'input':
      return isNumber(m.e) && isNumber(m.s) && isNumber(m.x) && isNumber(m.y) && isNumber(m.a)
        ? { t: 'input', e: m.e, s: m.s, x: m.x, y: m.y, a: m.a }
        : null;
    case 'calibration':
      return typeof m.ready === 'boolean' && typeof m.tilt === 'boolean'
        ? { t: 'calibration', ready: m.ready, tilt: m.tilt }
        : null;
    case 'action':
      return ACTIONS.includes(m.name as ActionName) ? { t: 'action', name: m.name as ActionName } : null;
    default:
      return null;
  }
}

function toStateMessage(value: unknown): StateMessage | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Fields;
  return m.t === 'state' &&
    PHASES.includes(m.phase as GamePhase) &&
    isNumber(m.time) &&
    isIdOrNull(m.stored) &&
    isIdOrNull(m.active) &&
    isNumber(m.remaining) &&
    isNumber(m.duration)
    ? {
        t: 'state',
        phase: m.phase as GamePhase,
        time: m.time,
        stored: m.stored,
        active: m.active,
        remaining: m.remaining,
        duration: m.duration,
      }
    : null;
}

/**
 * Validates a message from an untrusted client and rebuilds it from known fields,
 * so nothing unexpected is ever relayed. Returns null for anything malformed.
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  const m = parseFields(raw);
  if (!m) return null;
  switch (m.t) {
    case 'ping':
      return { t: 'ping' };
    case 'host.hello':
      return isOptionalId(m.session) && isOptionalId(m.token)
        ? { t: 'host.hello', session: m.session, token: m.token }
        : null;
    case 'controller.hello':
      return isId(m.session) && isOptionalId(m.token)
        ? { t: 'controller.hello', session: m.session, token: m.token }
        : null;
    case 'to-player': {
      const message = toStateMessage(m.message);
      return isId(m.player) && message ? { t: 'to-player', player: m.player, message } : null;
    }
    default:
      return toPlayerMessage(m);
  }
}
