import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { openDb, type Db } from './db/client.js';
import { broadcastCourt, registerSockets, type IoServer } from './realtime/sockets.js';
import { MatchService } from './services/match-service.js';

export interface AppOptions {
  dbPath: string;
  webDistDir?: string;
  logger?: boolean;
}

export interface App {
  fastify: FastifyInstance;
  io: IoServer;
  db: Db;
  matches: MatchService;
  close: () => Promise<void>;
}

/** Client-side routes served by the SPA's index.html. */
const SPA_ROUTE = /^\/(admin|court\/\d+\/(operator|display))(\/|$)/;

export async function createApp(opts: AppOptions): Promise<App> {
  // Per-request logs would bury real problems on venue day; errors are still logged.
  const fastify = Fastify({ logger: opts.logger ?? false, disableRequestLogging: true });
  const db = openDb(opts.dbPath);

  const io: IoServer = new Server(fastify.server, {
    // Displays may sit on flaky Wi-Fi; detect dead links within ~10 s.
    pingInterval: 5_000,
    pingTimeout: 5_000,
  });

  const matches = new MatchService(db, {
    onCourtChanged: (courtId) => broadcastCourt(io, db, courtId),
    log: fastify.log,
  });
  registerSockets(io, db, matches, fastify.log);

  fastify.get('/api/health', async () => ({ ok: true, serverNow: Date.now() }));

  const hasWeb = opts.webDistDir !== undefined && existsSync(join(opts.webDistDir, 'index.html'));
  if (hasWeb && opts.webDistDir) {
    await fastify.register(fastifyStatic, { root: opts.webDistDir, wildcard: false });
    fastify.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0] ?? '';
      if (req.method === 'GET' && (path === '/' || SPA_ROUTE.test(path))) {
        return reply.sendFile('index.html');
      }
      return reply
        .code(404)
        .send({ ok: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
    });
  }

  // Drop websocket clients before Fastify closes the HTTP server, or open upgrades keep it alive.
  fastify.addHook('preClose', async () => {
    matches.dispose();
    io.disconnectSockets(true);
    io.engine.close();
  });
  fastify.addHook('onClose', async () => {
    db.$client.close();
  });

  matches.recoverTimers();

  return { fastify, io, db, matches, close: () => fastify.close() };
}
