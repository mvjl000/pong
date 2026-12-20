import { createServer as createHttpServer, type RequestListener, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { fileURLToPath } from 'node:url';
import { NETWORK, PLAYERS } from '@tiltball/config';
import { type Certificates, ensureCertificates } from './certificates.ts';
import { localAddresses } from './network.ts';
import { attachRelay } from './relay.ts';
import { SessionRegistry } from './sessions.ts';
import { builtApps, type Handler, sourceApps } from './web.ts';

const isDev = process.argv.includes('--dev');
const httpPort = Number(process.env.PORT ?? NETWORK.httpPort);
const httpsPort = Number(process.env.HTTPS_PORT ?? NETWORK.httpsPort);
/**
 * Set when a tunnel or reverse proxy provides HTTPS, e.g. https://example.trycloudflare.com.
 * On Fly.io it follows from the app's name, unless the app has its own domain.
 */
const publicUrl = (
  process.env.PUBLIC_URL ?? (process.env.FLY_APP_NAME && `https://${process.env.FLY_APP_NAME}.fly.dev`)
)?.replace(/\/+$/, '');

const addresses = process.env.LAN_IP ? [process.env.LAN_IP] : localAddresses();
const lanHost = addresses[0] ?? 'localhost';

const certificates = publicUrl ? null : createCertificates();
const controllerOrigin =
  publicUrl ?? (certificates ? `https://${lanHost}:${httpsPort}` : `http://${lanHost}:${httpPort}`);

function createCertificates(): Certificates | null {
  try {
    return ensureCertificates(fileURLToPath(new URL('../../../.certs', import.meta.url)), addresses);
  } catch (error) {
    console.warn(`\nCould not create an HTTPS certificate, so phone tilt will not work:\n${error}\n`);
    return null;
  }
}

let handlers: Handler[] = [];
const listener: RequestListener = (request, response) => {
  const path = request.url?.split('?')[0];
  if (path === NETWORK.certificatePath && certificates) {
    response.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert' }).end(certificates.ca);
    return;
  }
  const next = (index: number): void => {
    const handler = handlers[index];
    if (handler) handler(request, response, () => next(index + 1));
    else response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  };
  next(0);
};

const http = createHttpServer(listener);
const https = certificates && createHttpsServer({ key: certificates.key, cert: certificates.cert }, listener);

const registry = new SessionRegistry({
  playersPerSession: PLAYERS.length,
  graceMs: NETWORK.sessionGraceMs,
  maxSessions: NETWORK.maxSessions,
});
/** Never listens itself: it collects hot reload connections from both real servers. */
const hotReload = isDev ? createHttpServer() : null;
attachRelay(
  https ? [http, https] : [http],
  registry,
  {
    controllerUrl: (session) => `${controllerOrigin}${NETWORK.controllerPath}?s=${session}`,
    certificateUrl: certificates ? `http://${lanHost}:${httpPort}${NETWORK.certificatePath}` : null,
    secure: controllerOrigin.startsWith('https:'),
  },
  hotReload ? (request, socket, head) => hotReload.emit('upgrade', request, socket, head) : undefined,
);

function listen(server: Server, port: number, variable: string): Promise<void> {
  return new Promise((resolve) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      console.error(
        error.code === 'EADDRINUSE'
          ? `Port ${port} is already in use. Choose another one with ${variable}=<port>.`
          : error.message,
      );
      process.exit(1);
    });
    server.listen(port, resolve);
  });
}

try {
  handlers = hotReload
    ? await sourceApps(hotReload, publicUrl ? [new URL(publicUrl).hostname] : [])
    : await builtApps();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
await listen(http, httpPort, 'PORT');
if (https) await listen(https, httpsPort, 'HTTPS_PORT');

console.log(`
  Game         http://localhost:${httpPort}
  Controller   ${controllerOrigin}${NETWORK.controllerPath} (scan the QR code in the game)
`);
if (addresses.length === 0 && !publicUrl) {
  console.warn('  No local network found: connect to Wi-Fi so that a phone can reach this computer.\n');
}
