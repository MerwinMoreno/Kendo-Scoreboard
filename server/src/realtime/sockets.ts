import {
  joinCourtSchema,
  loadMatchCommandSchema,
  operatorCommandSchema,
  type Ack,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@kendo/shared';
import type { Server, Socket } from 'socket.io';
import type { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { matches as matchesTable } from '../db/schema.js';
import { HttpError } from '../http/errors.js';
import { pinMatches } from '../http/admin-routes.js';
import { courtSnapshot, findCourtByNumber } from '../services/court-queries.js';
import type { AdminService } from '../services/admin-service.js';
import type { MatchService } from '../services/match-service.js';

interface SocketData {
  courtId?: number;
  role?: 'operator' | 'display';
}

export type IoServer = Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
type IoSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, SocketData>;

export const courtRoom = (courtId: number) => `court:${courtId}`;

interface Logger {
  error: (obj: unknown, msg?: string) => void;
}

function validationError(e: z.ZodError): Ack<never> {
  const issue = e.issues[0];
  const path = issue?.path.join('.') || 'input';
  return {
    ok: false,
    error: { code: 'VALIDATION', message: `${path}: ${issue?.message ?? 'invalid'}` },
  };
}

/**
 * Wrap a handler so a missing ack, bad input or thrown error can never crash the
 * server: the client always gets a structured error back.
 */
function handler<T>(
  log: Logger,
  fn: (input: unknown) => Ack<T>,
): (input: unknown, ack?: unknown) => void {
  return (input, ack) => {
    let res: Ack<T>;
    try {
      res = fn(input);
    } catch (e) {
      log.error(e, 'socket handler failed');
      res = { ok: false, error: { code: 'INTERNAL', message: 'Server error; please retry' } };
    }
    if (typeof ack === 'function') ack(res);
  };
}

export const ADMIN_ROOM = 'admin';

export function registerSockets(
  io: IoServer,
  db: Db,
  matches: MatchService,
  log: Logger,
  adminPin: string | null,
  admin: Pick<AdminService, 'assignCourt'>,
): void {
  io.on('connection', (socket: IoSocket) => {
    socket.on('time:ping', (_clientSendMs, ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on(
      'admin:join',
      handler(log, (input) => {
        const pin = (input as { pin?: unknown } | null)?.pin;
        if (!pinMatches(adminPin, pin)) {
          return { ok: false, error: { code: 'BAD_PIN', message: 'Admin PIN required' } };
        }
        void socket.join(ADMIN_ROOM);
        return { ok: true, data: undefined };
      }),
    );

    socket.on(
      'court:join',
      handler(log, (input) => {
        const parsed = joinCourtSchema.safeParse(input);
        if (!parsed.success) return validationError(parsed.error);
        const court = findCourtByNumber(db, parsed.data.courtNumber);
        if (!court) {
          return {
            ok: false,
            error: {
              code: 'COURT_NOT_FOUND',
              message: `Court ${parsed.data.courtNumber} does not exist`,
            },
          };
        }
        for (const room of socket.rooms) if (room !== socket.id) void socket.leave(room);
        void socket.join(courtRoom(court.id));
        socket.data.courtId = court.id;
        socket.data.role = parsed.data.role;
        const snapshot = courtSnapshot(db, court.id, Date.now());
        if (!snapshot) throw new Error(`court ${court.id} vanished`);
        return { ok: true, data: snapshot };
      }),
    );

    const operatorCourt = (): Ack<number> => {
      if (socket.data.courtId === undefined) {
        return { ok: false, error: { code: 'NOT_JOINED', message: 'Join a court first' } };
      }
      if (socket.data.role !== 'operator') {
        return {
          ok: false,
          error: { code: 'FORBIDDEN', message: 'Only operator screens can do that' },
        };
      }
      return { ok: true, data: socket.data.courtId };
    };

    socket.on(
      'match:load',
      handler(log, (input) => {
        const court = operatorCourt();
        if (!court.ok) return court;
        const parsed = loadMatchCommandSchema.safeParse(input);
        if (!parsed.success) return validationError(parsed.error);
        return matches.loadMatch(court.data, parsed.data.matchId, parsed.data.clientCmdId);
      }),
    );

    socket.on(
      'match:command',
      handler(log, (input) => {
        const court = operatorCourt();
        if (!court.ok) return court;
        const parsed = operatorCommandSchema.safeParse(input);
        if (!parsed.success) return validationError(parsed.error);
        return matches.execute(court.data, parsed.data);
      }),
    );

    socket.on(
      'match:dequeue',
      handler(log, (input) => {
        const court = operatorCourt();
        if (!court.ok) return court;
        const parsed = loadMatchCommandSchema.safeParse(input);
        if (!parsed.success) return validationError(parsed.error);
        const m = db
          .select({ courtId: matchesTable.courtId })
          .from(matchesTable)
          .where(eq(matchesTable.id, parsed.data.matchId))
          .get();
        if (!m || m.courtId !== court.data) {
          return {
            ok: false,
            error: { code: 'WRONG_MATCH', message: "That match is not in this court's queue" },
          };
        }
        try {
          admin.assignCourt(parsed.data.matchId, { courtId: null });
        } catch (e) {
          if (e instanceof HttpError)
            return { ok: false, error: { code: 'WRONG_MATCH', message: e.message } };
          throw e;
        }
        return { ok: true, data: undefined };
      }),
    );
  });
}

export function broadcastCourt(io: IoServer, db: Db, courtId: number): void {
  const snapshot = courtSnapshot(db, courtId, Date.now());
  if (snapshot) io.to(courtRoom(courtId)).emit('court:state', snapshot);
}
