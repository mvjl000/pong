import {
  ACTIONS,
  type ActionName,
  type EffectState,
  type ClientMessage,
  type GameMode,
  type GamePhase,
  type PlayerMessage,
  type SeatStatus,
  type Side,
  type StateMessage,
} from './messages.ts';

type Fields = Record<string, unknown>;

const PHASES: readonly GamePhase[] = ['waiting', 'ready', 'countdown', 'playing', 'paused', 'gameover'];
const MODES: readonly GameMode[] = ['solo', 'versus'];
const SEAT_STATUSES: readonly SeatStatus[] = ['open', 'calibrating', 'ready', 'lost'];
const SIDES: readonly Side[] = ['you', 'rival'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const isOptionalId = (v: unknown): v is string | undefined => v === undefined || isId(v);

const isOneOf = <T extends string>(options: readonly T[], v: unknown): v is T => options.includes(v as T);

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
      return isOneOf<ActionName>(ACTIONS, m.name) ? { t: 'action', name: m.name } : null;
    default:
      return null;
  }
}

function toEffects(value: unknown): EffectState[] | null {
  if (!Array.isArray(value)) return null;
  const effects: EffectState[] = [];
  for (const item of value as (Fields | null)[]) {
    if (!isId(item?.kind) || !isNumber(item.remaining) || !isNumber(item.duration)) return null;
    effects.push({ kind: item.kind, remaining: item.remaining, duration: item.duration });
  }
  return effects;
}

function toStateMessage(value: unknown): StateMessage | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Fields;
  const score = m.score as Fields | null | undefined;
  const effects = toEffects(m.effects);
  return m.t === 'state' &&
    isOneOf(PHASES, m.phase) &&
    isOneOf(MODES, m.mode) &&
    typeof m.inGame === 'boolean' &&
    isOneOf(SEAT_STATUSES, m.rival) &&
    isNumber(score?.you) &&
    isNumber(score.rival) &&
    (m.lastPoint === null || isOneOf(SIDES, m.lastPoint)) &&
    (m.winner === null || isOneOf(SIDES, m.winner)) &&
    isNumber(m.time) &&
    typeof m.lastChance === 'boolean' &&
    effects
    ? {
        t: 'state',
        phase: m.phase,
        mode: m.mode,
        inGame: m.inGame,
        rival: m.rival,
        score: { you: score.you, rival: score.rival },
        lastPoint: m.lastPoint,
        winner: m.winner,
        time: m.time,
        lastChance: m.lastChance,
        effects,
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
    case 'release-seat':
      return isId(m.player) ? { t: 'release-seat', player: m.player } : null;
    case 'to-player': {
      const message = toStateMessage(m.message);
      return isId(m.player) && message ? { t: 'to-player', player: m.player, message } : null;
    }
    default:
      return toPlayerMessage(m);
  }
}
