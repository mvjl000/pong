import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { NETWORK } from '@tiltball/config';
import { type ClientMessage, parseClientMessage, type ServerMessage } from '@tiltball/protocol';
import { type WebSocket, WebSocketServer } from 'ws';
import type { Peer, SessionRegistry } from './sessions.ts';

export interface ControllerLinks {
  controllerUrl(sessionId: string): string;
  certificateUrl: string | null;
  secure: boolean;
}

export type UpgradeHandler = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;

/**
 * Serves the game's WebSocket on every given HTTP(S) server. Connections to other paths go to
 * `onOther`, and are refused by default: left unanswered, they would hold up the browser.
 */
export function attachRelay(
  servers: Server[],
  registry: SessionRegistry,
  links: ControllerLinks,
  onOther: UpgradeHandler = (_request, socket) => socket.destroy(),
): void {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: NETWORK.maxMessageBytes,
    perMessageDeflate: false,
  });

  for (const server of servers) {
    server.on('upgrade', (request, socket, head) => {
      if (request.url?.split('?')[0] !== NETWORK.socketPath) return onOther(request, socket, head);
      sockets.handleUpgrade(request, socket, head, (ws) => serve(ws, registry, links));
    });
  }
}

type Role =
  | { onMessage(message: ClientMessage): void; onClose(): void }
  | null;

function serve(ws: WebSocket, registry: SessionRegistry, links: ControllerLinks): void {
  const peer: Peer = {
    send: (message: ServerMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    },
    close: () => ws.close(),
  };
  let role: Role = null;

  ws.on('message', (data, isBinary) => {
    const message = isBinary ? null : parseClientMessage(data.toString());
    if (!message) return;
    if (message.t === 'ping') peer.send({ t: 'pong' });
    else if (role) role.onMessage(message);
    else if (message.t === 'host.hello') role = joinAsHost(message.session, message.token);
    else if (message.t === 'controller.hello') role = joinAsController(message.session, message.token);
  });
  ws.on('close', () => role?.onClose());
  ws.on('error', () => ws.terminate());

  // Browsers answer these pings even when the page is throttled, so a missed one
  // means the device is really gone.
  let alive = true;
  ws.on('pong', () => (alive = true));
  const heartbeat = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, NETWORK.serverHeartbeatMs);
  ws.on('close', () => clearInterval(heartbeat));

  function joinAsHost(id?: string, token?: string): Role {
    const session = registry.joinHost(peer, id, token);
    if (typeof session === 'string') {
      peer.send({ t: 'error', code: session });
      return null;
    }
    peer.send({
      t: 'host.welcome',
      session: session.id,
      token: session.hostToken,
      controllerUrl: links.controllerUrl(session.id),
      certificateUrl: links.certificateUrl,
      secure: links.secure,
    });
    registry.announceToHost(session);
    return {
      onMessage: (message) => {
        if (message.t === 'to-player') registry.relayToPlayer(session, peer, message.player, message.message);
        if (message.t === 'release-seat') registry.releaseSlot(session, peer, message.player);
      },
      onClose: () => registry.leaveHost(session, peer),
    };
  }

  function joinAsController(id: string, token?: string): Role {
    const joined = registry.joinController(peer, id, token);
    if (typeof joined === 'string') {
      peer.send({ t: 'error', code: joined });
      return null;
    }
    const { session, slot } = joined;
    peer.send({
      t: 'controller.welcome',
      player: slot.player,
      token: slot.token,
      host: session.host !== null,
    });
    session.host?.send({ t: 'player.presence', player: slot.player, connected: true });
    return {
      onMessage: (message) => {
        if (message.t === 'input' || message.t === 'action' || message.t === 'calibration') {
          registry.relayToHost(session, slot, peer, message);
        }
      },
      onClose: () => registry.leaveController(session, slot, peer),
    };
  }
}
