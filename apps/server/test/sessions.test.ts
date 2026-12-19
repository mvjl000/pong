import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '@tiltball/protocol';
import { type Peer, type Session, SessionRegistry } from '../src/sessions.ts';

class FakePeer implements Peer {
  received: ServerMessage[] = [];
  closed = false;
  send(message: ServerMessage) {
    this.received.push(message);
  }
  close() {
    this.closed = true;
  }
}

const input = { t: 'input', e: 1, s: 1, x: 0, y: 0, a: 0 } as const;

describe('SessionRegistry', () => {
  let registry: SessionRegistry;
  const host = (peer = new FakePeer(), id?: string, token?: string) => ({
    peer,
    session: registry.joinHost(peer, id, token) as Session,
  });
  const join = (id: string, token?: string) => {
    const peer = new FakePeer();
    return { peer, joined: registry.joinController(peer, id, token) };
  };
  const mustJoin = (id: string, token?: string) => {
    const { peer, joined } = join(id, token);
    if (typeof joined === 'string') throw new Error(joined);
    return { peer, ...joined };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    registry = new SessionRegistry({ playersPerSession: 1, graceMs: 1000, maxSessions: 3 });
  });
  afterEach(() => vi.useRealTimers());

  it('relays only within a session', () => {
    const a = host();
    const b = host();
    const phone = mustJoin(a.session.id);
    registry.relayToHost(phone.session, phone.slot, phone.peer, input);
    expect(a.peer.received).toEqual([{ t: 'from-player', player: 'p1', message: input }]);
    expect(b.peer.received).toEqual([]);
    expect(a.session.id).not.toBe(b.session.id);
  });

  it('rejects unknown sessions and a second phone', () => {
    const { session } = host();
    expect(join('NOPE').joined).toBe('session-not-found');
    mustJoin(session.id);
    expect(join(session.id).joined).toBe('session-full');
  });

  it('lets the same phone reclaim its place from a dead connection', () => {
    const { session, peer } = host();
    const first = mustJoin(session.id);
    const second = mustJoin(session.id, first.slot.token);
    expect(first.peer.closed).toBe(true);
    peer.received = [];
    // The old socket's late close and input must not affect the new one.
    registry.leaveController(session, first.slot, first.peer);
    registry.relayToHost(session, first.slot, first.peer, input);
    expect(peer.received).toEqual([]);
    expect(second.slot.player).toBe('p1');
  });

  it('gives an abandoned place to a new phone and locks out the old one', () => {
    const { session } = host();
    const first = mustJoin(session.id);
    const oldToken = first.slot.token;
    registry.leaveController(session, first.slot, first.peer);
    mustJoin(session.id);
    expect(join(session.id, oldToken).joined).toBe('session-full');
  });

  it('seats two phones and routes to each separately', () => {
    registry = new SessionRegistry({ playersPerSession: 2, graceMs: 1000, maxSessions: 3 });
    const { session, peer } = host();
    const first = mustJoin(session.id);
    const second = mustJoin(session.id);
    expect([first.slot.player, second.slot.player]).toEqual(['p1', 'p2']);
    expect(join(session.id).joined).toBe('session-full');

    peer.received = [];
    registry.relayToHost(session, second.slot, second.peer, input);
    expect(peer.received).toEqual([{ t: 'from-player', player: 'p2', message: input }]);

    const state = {
      t: 'state', phase: 'ready', mode: 'versus', inGame: true, rival: 'ready', score: { you: 0, rival: 0 },
      lastPoint: null, winner: null, time: 0, lastChance: false, active: null, remaining: 0, duration: 5000,
    } as const;
    registry.relayToPlayer(session, peer, 'p2', state);
    expect(second.peer.received).toEqual([state]);
    expect(first.peer.received).toEqual([]);

    // Player 1 leaves and returns: same seat, while player 2 is untouched.
    registry.leaveController(session, first.slot, first.peer);
    expect(mustJoin(session.id, first.slot.token).slot.player).toBe('p1');
    expect(second.peer.closed).toBe(false);
  });

  it('hands a released seat to the next phone, but never one in use', () => {
    registry = new SessionRegistry({ playersPerSession: 2, graceMs: 1000, maxSessions: 3 });
    const { session, peer } = host();
    const first = mustJoin(session.id);
    registry.releaseSlot(session, peer, 'p1');
    expect(mustJoin(session.id).slot.player).toBe('p2');
    registry.leaveController(session, first.slot, first.peer);
    registry.releaseSlot(session, new FakePeer(), 'p1');
    expect(session.slots).toHaveLength(2);
    registry.releaseSlot(session, peer, 'p1');
    expect(mustJoin(session.id).slot.player).toBe('p1');
  });

  it('keeps the phone paired while the host reloads', () => {
    const first = host();
    const phone = mustJoin(first.session.id);
    registry.leaveHost(first.session, first.peer);
    expect(phone.peer.received.at(-1)).toEqual({ t: 'host.presence', connected: false });
    vi.advanceTimersByTime(900);
    const second = host(new FakePeer(), first.session.id, first.session.hostToken);
    registry.announceToHost(second.session);
    expect(second.session).toBe(first.session);
    expect(second.peer.received).toEqual([{ t: 'player.presence', player: 'p1', connected: true }]);
    vi.advanceTimersByTime(5000);
    expect(phone.peer.closed).toBe(false);
  });

  it('does not let a stranger take over a session', () => {
    const { session, peer } = host();
    const stranger = host(new FakePeer(), session.id, 'wrong');
    expect(stranger.session.id).not.toBe(session.id);
    expect(peer.closed).toBe(false);
  });

  it('restores a session after a server restart', () => {
    const { session } = host(new FakePeer(), 'OLDSESSION', 'old-token');
    expect(session.id).toBe('OLDSESSION');
    mustJoin('OLDSESSION');
  });

  it('expires abandoned sessions and caps their number', () => {
    const a = host();
    host();
    host();
    expect(registry.joinHost(new FakePeer())).toBe('server-full');
    registry.leaveHost(a.session, a.peer);
    vi.advanceTimersByTime(1001);
    expect(join(a.session.id).joined).toBe('session-not-found');
    expect(typeof registry.joinHost(new FakePeer())).toBe('object');
  });
});
