import { existsSync } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { NETWORK } from '@tiltball/config';

export type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

const appDir = (name: string) => fileURLToPath(new URL(`../../${name}`, import.meta.url));

/** Serves the built apps: the game at `/`, the controller at its own path. */
export async function builtApps(): Promise<Handler[]> {
  const { default: sirv } = await import('sirv');
  const game = `${appDir('game')}/dist`;
  const controller = `${appDir('controller')}/dist`;
  if (!existsSync(game) || !existsSync(controller)) {
    throw new Error('The apps have not been built yet. Run "pnpm build" first, or use "pnpm dev".');
  }
  const serveController = sirv(controller, { etag: true });
  const prefix = NETWORK.controllerPath.slice(0, -1);
  return [
    (request, response, next) => {
      if (!request.url?.startsWith(NETWORK.controllerPath)) return next();
      request.url = request.url.slice(prefix.length);
      serveController(request, response, next);
    },
    sirv(game, { etag: true }),
  ];
}

/**
 * Serves both apps from source with hot reload.
 * @param hotReload receives the WebSocket upgrades that are meant for Vite
 */
export async function sourceApps(hotReload: Server, allowedHosts: string[]): Promise<Handler[]> {
  const { createServer } = await import('vite');
  const start = (name: string) =>
    createServer({
      root: appDir(name),
      server: { middlewareMode: true, hmr: { server: hotReload }, allowedHosts },
      appType: 'spa',
    });
  const controller = await start('controller');
  const game = await start('game');
  return [
    (request, response, next) =>
      request.url?.startsWith(NETWORK.controllerPath) ? controller.middlewares(request, response, next) : next(),
    game.middlewares,
  ];
}
