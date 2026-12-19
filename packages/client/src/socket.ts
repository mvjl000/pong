import type { ClientMessage, ServerMessage } from '@tiltball/protocol';

export interface SocketTimings {
  pingIntervalMs: number;
  pongTimeoutMs: number;
  reconnectMinMs: number;
  reconnectMaxMs: number;
}

export interface SocketHandlers {
  /** Called on every successful connection; send the hello message here. */
  onOpen(): void;
  onMessage(message: ServerMessage): void;
  /** Called once per lost connection; a reconnect is already scheduled. */
  onClose(): void;
}

/**
 * Browser WebSocket that reconnects by itself. Messages are never queued while offline:
 * late input is worse than lost input.
 */
export class ReconnectingSocket {
  readonly #url: string;
  readonly #timings: SocketTimings;
  readonly #handlers: SocketHandlers;
  #socket: WebSocket | null = null;
  #attempts = 0;
  #stopped = false;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #pingTimer: ReturnType<typeof setInterval> | undefined;
  /** When the oldest unanswered ping was sent, or null if the server has answered. */
  #awaitingSince: number | null = null;

  constructor(url: string, timings: SocketTimings, handlers: SocketHandlers) {
    this.#url = url;
    this.#timings = timings;
    this.#handlers = handlers;
    this.#connect();
    window.addEventListener('online', this.#retryNow);
    document.addEventListener('visibilitychange', this.#retryNow);
  }

  get isOpen(): boolean {
    return this.#socket?.readyState === WebSocket.OPEN;
  }

  /** Bytes waiting to leave this device; above zero means the network is falling behind. */
  get backlog(): number {
    return this.#socket?.bufferedAmount ?? 0;
  }

  send(message: ClientMessage): boolean {
    if (!this.isOpen) return false;
    this.#socket!.send(JSON.stringify(message));
    return true;
  }

  /** Closes the connection for good. */
  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retryTimer);
    window.removeEventListener('online', this.#retryNow);
    document.removeEventListener('visibilitychange', this.#retryNow);
    this.#drop();
  }

  #connect(): void {
    clearTimeout(this.#retryTimer);
    const socket = new WebSocket(this.#url);
    this.#socket = socket;
    // Also bounds how long a connection attempt may hang.
    this.#awaitingSince = performance.now();
    this.#pingTimer = setInterval(this.#checkAlive, this.#timings.pingIntervalMs);

    socket.onopen = () => {
      this.#attempts = 0;
      this.#awaitingSince = null;
      this.#handlers.onOpen();
    };
    socket.onmessage = (event) => {
      this.#awaitingSince = null;
      const message = JSON.parse(event.data as string) as ServerMessage;
      if (message.t !== 'pong') this.#handlers.onMessage(message);
    };
    socket.onclose = () => this.#drop();
  }

  #checkAlive = (): void => {
    const now = performance.now();
    if (this.#awaitingSince !== null) {
      if (now - this.#awaitingSince > this.#timings.pongTimeoutMs) this.#drop();
      return;
    }
    if (this.send({ t: 'ping' })) this.#awaitingSince = now;
  };

  #drop(): void {
    const socket = this.#socket;
    if (!socket) return;
    clearInterval(this.#pingTimer);
    this.#socket = null;
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
    if (!this.#stopped) {
      const { reconnectMinMs, reconnectMaxMs } = this.#timings;
      const delay = Math.min(reconnectMaxMs, reconnectMinMs * 2 ** this.#attempts++);
      this.#retryTimer = setTimeout(() => this.#connect(), delay * (0.75 + Math.random() * 0.5));
    }
    this.#handlers.onClose();
  }

  #retryNow = (): void => {
    if (!this.#stopped && !this.#socket && document.visibilityState === 'visible') this.#connect();
  };
}
