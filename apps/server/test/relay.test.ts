import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClientMessage, ServerMessage, StateMessage } from '@tiltball/protocol';
import { WebSocket } from 'ws';
import { attachRelay } from '../src/relay.ts';
import { SessionRegistry } from '../src/sessions.ts';

type Received<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

let clients: Client[] = [];

/** A real WebSocket client that can wait for messages. */
class Client {
  readonly #socket: WebSocket;
  #inbox: ServerMessage[] = [];
  #wake: () => void = () => {};

  constructor(port: number) {
    clients.push(this);
    this.#socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.#socket.on('message', (data) => {
      this.#inbox.push(JSON.parse(data.toString()) as ServerMessage);
      this.#wake();
    });
  }

  async send(message: ClientMessage | string): Promise<this> {
    if (this.#socket.readyState !== WebSocket.OPEN) await new Promise((r) => this.#socket.once('open', r));
    this.#socket.send(typeof message === 'string' ? message : JSON.stringify(message));
    return this;
  }

  async next<T extends ServerMessage['t']>(type: T): Promise<Received<T>> {
    for (;;) {
      const index = this.#inbox.findIndex((m) => m.t === type);
      if (index >= 0) return this.#inbox.splice(index, 1)[0] as Received<T>;
      await new Promise<void>((resolve) => (this.#wake = resolve));
    }
  }

  close(): void {
    this.#socket.close();
  }

  terminate(): void {
    this.#socket.terminate();
  }
}

describe('relay over real sockets', () => {
  let server: Server;
  let port = 0;

  async function listen(): Promise<void> {
    server = createServer();
    const registry = new SessionRegistry({ playersPerSession: 1, graceMs: 1000, maxSessions: 10 });
    attachRelay([server], registry, {
      controllerUrl: (id) => `https://host/c/?s=${id}`,
      certificateUrl: null,
      secure: true,
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  }

  async function shutDown(): Promise<void> {
    // Node waits for upgraded connections, so they have to go first.
    for (const client of clients) client.terminate();
    clients = [];
    await new Promise((resolve) => server.close(resolve));
  }

  beforeEach(listen);
  afterEach(shutDown);

  it('pairs a phone with a desktop and relays both ways', async () => {
    const host = await new Client(port).send({ t: 'host.hello' });
    const welcome = await host.next('host.welcome');
    expect(welcome.controllerUrl).toBe(`https://host/c/?s=${welcome.session}`);

    const phone = await new Client(port).send({ t: 'controller.hello', session: welcome.session });
    expect(await phone.next('controller.welcome')).toMatchObject({ player: 'p1', host: true });
    expect(await host.next('player.presence')).toMatchObject({ player: 'p1', connected: true });

    const input = { t: 'input', e: 1, s: 1, x: 5, y: -5, a: 0.2 } as const;
    await phone.send(input);
    expect(await host.next('from-player')).toEqual({ t: 'from-player', player: 'p1', message: input });

    const state: StateMessage = {
      t: 'state', phase: 'playing', mode: 'versus', inGame: true, rival: 'lost', score: { you: 2, rival: 1 },
      lastPoint: 'you', winner: null, time: 10, lastChance: true, 
      effects: [{ kind: 'floor', remaining: 1200, duration: 5000 }, { kind: 'long', remaining: 9000, duration: 10000 }],
    };
    await host.send({ t: 'to-player', player: 'p1', message: state });
    expect(await phone.next('state')).toEqual(state);

    phone.close();
    expect(await host.next('player.presence')).toMatchObject({ connected: false });
  });

  it('refuses sockets on other paths instead of leaving them hanging', async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/elsewhere`);
    await new Promise((resolve) => socket.once('error', resolve));
  });

  it('ignores malformed and out-of-role messages', async () => {
    const host = await new Client(port).send({ t: 'host.hello' });
    const { session } = await host.next('host.welcome');
    const phone = await new Client(port).send({ t: 'controller.hello', session });
    await phone.next('controller.welcome');
    await phone.send('garbage');
    await host.send(JSON.stringify({ t: 'to-player', player: 'p1', message: { t: 'state', effects: [null] } }));
    await phone.send({
      t: 'to-player', player: 'p1',
      message: {
        t: 'state', phase: 'gameover', mode: 'solo', inGame: true, rival: 'open', score: { you: 0, rival: 0 },
        lastPoint: null, winner: null, time: 0, lastChance: false, effects: [],
      },
    });
    await phone.send({ t: 'action', name: 'swing' });
    // Only the valid action arrives, and the connection survived the rest.
    expect((await host.next('from-player')).message).toEqual({ t: 'action', name: 'swing' });
  });

  it('keeps both sides paired across a server restart', async () => {
    const host = await new Client(port).send({ t: 'host.hello' });
    const { session, token } = await host.next('host.welcome');
    await shutDown();
    await listen();

    const phone = await new Client(port).send({ t: 'controller.hello', session });
    expect(await phone.next('error')).toMatchObject({ code: 'session-not-found' });
    const returning = await new Client(port).send({ t: 'host.hello', session, token });
    expect(await returning.next('host.welcome')).toMatchObject({ session });
    await phone.send({ t: 'controller.hello', session });
    expect(await phone.next('controller.welcome')).toMatchObject({ host: true });
  });
});
