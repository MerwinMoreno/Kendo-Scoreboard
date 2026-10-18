import { timingSafeEqual } from 'node:crypto';
import { idParamSchema } from '@kendo/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AdminService } from '../services/admin-service.js';
import { HttpError, parse } from './errors.js';

export const PIN_HEADER = 'x-admin-pin';

export function pinMatches(expected: string | null, given: unknown): boolean {
  if (expected === null) return true;
  if (typeof given !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const idOf = (req: FastifyRequest) => parse(idParamSchema, req.params).id;
const ok = <T>(data: T) => ({ ok: true as const, data });

/**
 * Admin REST API. Reads are open (so displays and spectators on the LAN never need a
 * PIN); every change requires the admin PIN when one is configured.
 */
export function registerAdminRoutes(
  app: FastifyInstance,
  admin: AdminService,
  adminPin: string | null,
): void {
  app.addHook('preHandler', async (req) => {
    if (!req.url.startsWith('/api/') || req.method === 'GET' || req.method === 'HEAD') return;
    if (!pinMatches(adminPin, req.headers[PIN_HEADER])) {
      throw new HttpError(401, 'BAD_PIN', 'Admin PIN required');
    }
  });

  app.post('/api/admin/check-pin', async () => ok(true));

  app.get('/api/tournament', async () => ok(admin.tournament()));
  app.post('/api/tournament', async (req) => ok(admin.createTournament(req.body)));
  app.patch('/api/tournament', async (req) => ok(admin.updateTournament(req.body)));
  app.get('/api/courts/board', async () => ok(admin.courtBoard()));
  app.put('/api/courts/:id/queue', async (req) => {
    admin.reorderQueue(idOf(req), req.body);
    return ok(null);
  });

  app.get('/api/players', async () => ok(admin.listPlayers()));
  app.post('/api/players', async (req) => ok(admin.createPlayer(req.body)));
  app.put('/api/players/:id', async (req) => ok(admin.updatePlayer(idOf(req), req.body)));
  app.delete('/api/players/:id', async (req) => {
    admin.deletePlayer(idOf(req));
    return ok(null);
  });

  app.get('/api/divisions', async () => ok(admin.listDivisions()));
  app.post('/api/divisions', async (req) => ok(admin.createDivision(req.body)));
  app.put('/api/divisions/:id', async (req) => ok(admin.updateDivision(idOf(req), req.body)));
  app.delete('/api/divisions/:id', async (req) => {
    admin.deleteDivision(idOf(req));
    return ok(null);
  });

  app.get('/api/matches', async () => ok(admin.listMatches()));
  app.post('/api/matches', async (req) => ok(admin.createMatch(req.body)));
  app.post('/api/matches/:id/court', async (req) => ok(admin.assignCourt(idOf(req), req.body)));
  app.delete('/api/matches/:id', async (req) => {
    admin.deleteMatch(idOf(req));
    return ok(null);
  });
}
