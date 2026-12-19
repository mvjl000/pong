export const NETWORK = {
  httpPort: 8080,
  httpsPort: 8443,
  socketPath: '/ws',
  controllerPath: '/c/',
  certificatePath: '/ca.crt',

  /** Clients ping the server this often and reconnect if it goes quiet. */
  pingIntervalMs: 1000,
  pongTimeoutMs: 4000,
  reconnectMinMs: 250,
  reconnectMaxMs: 3000,

  /** The server drops sockets that miss a protocol-level ping for this long. */
  serverHeartbeatMs: 2500,
  /** A session outlives its host by this long, so a page reload can resume it. */
  sessionGraceMs: 10 * 60_000,
  maxSessions: 500,
  maxMessageBytes: 1024,

  /** The host treats a phone that is connected but silent for this long as lost. */
  inputTimeoutMs: 1200,
  /** In the lobby, a disconnected player's seat opens up again after this long. */
  seatHoldMs: 8000,
  /** The host refreshes the phone's display at least this often while playing. */
  stateIntervalMs: 500,
};
