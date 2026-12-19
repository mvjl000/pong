import { randomBytes } from 'node:crypto';
import type { ErrorCode, PlayerId, PlayerMessage, ServerMessage, StateMessage } from '@tiltball/protocol';

/** The part of a socket that sessions need; keeps this file testable without a network. */
export interface Peer {
  send(message: ServerMessage): void;
  close(): void;
}

interface Slot {
  player: PlayerId;
  /** Lets the same phone reclaim its place after a connection loss. */
  token: string;
  peer: Peer | null;
}

export interface Session {
  id: string;
  hostToken: string;
  host: Peer | null;
  slots: Slot[];
  expiry: NodeJS.Timeout | undefined;
}

export interface SessionOptions {
  playersPerSession: number;
  graceMs: number;
  maxSessions: number;
}

// No look-alike characters, so an id can also be read aloud or typed.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const createId = () => Array.from(randomBytes(10), (byte) => ALPHABET[byte % ALPHABET.length]).join('');
const createToken = () => randomBytes(24).toString('base64url');

/** Pairs desktops with phones and relays between them. Sessions never see each other. */
export class SessionRegistry {
  readonly #sessions = new Map<string, Session>();
  readonly #options: SessionOptions;

  constructor(options: SessionOptions) {
    this.#options = options;
  }

  joinHost(peer: Peer, id?: string, token?: string): Session | ErrorCode {
    let session = id ? this.#sessions.get(id) : undefined;
    // A wrong token means someone else's session: hand out a fresh one instead.
    const wantsResume = id !== undefined && token !== undefined && (!session || session.hostToken === token);
    if (!wantsResume) session = undefined;

    if (!session) {
      if (this.#sessions.size >= this.#options.maxSessions) return 'server-full';
      // Recreating an unknown session under its old id keeps the phone paired across a
      // server restart.
      session = {
        id: wantsResume ? id : createId(),
        hostToken: wantsResume ? token : createToken(),
        host: null,
        slots: [],
        expiry: undefined,
      };
      this.#sessions.set(session.id, session);
    }

    clearTimeout(session.expiry);
    this.#evict(session.host, peer);
    session.host = peer;
    return session;
  }

  /** Call after the host has been welcomed. */
  announceToHost(session: Session): void {
    for (const slot of session.slots) {
      if (!slot.peer) continue;
      session.host?.send({ t: 'player.presence', player: slot.player, connected: true });
      slot.peer.send({ t: 'host.presence', connected: true });
    }
  }

  joinController(peer: Peer, id: string, token?: string): { session: Session; slot: Slot } | ErrorCode {
    const session = this.#sessions.get(id);
    if (!session) return 'session-not-found';

    const slot = session.slots.find((s) => s.token === token) ?? this.#freeSlot(session);
    if (!slot) return 'session-full';
    this.#evict(slot.peer, peer);
    slot.peer = peer;
    return { session, slot };
  }

  leaveHost(session: Session, peer: Peer): void {
    if (session.host !== peer) return;
    session.host = null;
    for (const slot of session.slots) slot.peer?.send({ t: 'host.presence', connected: false });
    session.expiry = setTimeout(() => this.#expire(session), this.#options.graceMs);
    session.expiry.unref();
  }

  leaveController(session: Session, slot: Slot, peer: Peer): void {
    if (slot.peer !== peer) return;
    slot.peer = null;
    session.host?.send({ t: 'player.presence', player: slot.player, connected: false });
  }

  relayToHost(session: Session, slot: Slot, peer: Peer, message: PlayerMessage): void {
    if (slot.peer === peer) session.host?.send({ t: 'from-player', player: slot.player, message });
  }

  relayToPlayer(session: Session, peer: Peer, player: PlayerId, message: StateMessage): void {
    if (session.host === peer) session.slots.find((s) => s.player === player)?.peer?.send(message);
  }

  /** Forgets a player who has left, if the host no longer keeps their place. */
  releaseSlot(session: Session, peer: Peer, player: PlayerId): void {
    if (session.host !== peer) return;
    session.slots = session.slots.filter((s) => s.player !== player || s.peer);
  }

  #freeSlot(session: Session): Slot | undefined {
    for (let seat = 1; seat <= this.#options.playersPerSession; seat++) {
      const player = `p${seat}`;
      if (session.slots.some((s) => s.player === player)) continue;
      const slot: Slot = { player, token: createToken(), peer: null };
      session.slots.push(slot);
      return slot;
    }
    // Once every place has been handed out, a phone that left gives up its own to the next one.
    const vacant = session.slots.find((s) => !s.peer);
    if (vacant) vacant.token = createToken();
    return vacant;
  }

  #evict(old: Peer | null, next: Peer): void {
    if (!old || old === next) return;
    old.send({ t: 'error', code: 'replaced' });
    old.close();
  }

  #expire(session: Session): void {
    this.#sessions.delete(session.id);
    for (const slot of session.slots) slot.peer?.close();
  }
}
