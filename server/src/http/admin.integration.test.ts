import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import type {
  AdminMatchDto,
  ClientToServerEvents,
  CourtBoardDto,
  DivisionDto,
  PlayerDto,
  ServerToClientEvents,
  TournamentDto,
} from '@kendo/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '../app.js';
import { PIN_HEADER } from './admin-routes.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let dir: string;
let app: App;
let url: string;
const clients: Client[] = [];

async function start(adminPin: string | null = null) {
  dir = mkdtempSync(joinPath(tmpdir(), 'kendo-admin-'));
  app = await createApp({ dbPath: joinPath(dir, 'admin.db'), adminPin });
  await app.fastify.listen({ host: '127.0.0.1', port: 0 });
  const addr = app.fastify.server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  url = `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.disconnect();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Res<T> {
  status: number;
  body:
    | { ok: true; data: T }
    | { ok: false; error: { code: string; message: string; existing?: PlayerDto } };
}

async function api<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  payload?: unknown,
  headers: Record<string, string> = {},
): Promise<Res<T>> {
  const r = await app.fastify.inject({
    method,
    url: path,
    headers,
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  return { status: r.statusCode, body: r.json() };
}

/** Call that must succeed; returns its data. */
async function ok<T>(
  method: Parameters<typeof api>[0],
  path: string,
  payload?: unknown,
): Promise<T> {
  const r = await api<T>(method, path, payload);
  if (!r.body.ok)
    throw new Error(`${method} ${path}: ${r.status} ${r.body.error.code} ${r.body.error.message}`);
  return r.body.data;
}

async function setup() {
  const t = await ok<TournamentDto>('POST', '/api/tournament', { name: 'Nationals 2026' });
  const div = await ok<DivisionDto>('POST', '/api/divisions', {
    name: 'Men Open',
    rules: { matchTimeMs: 180_000 },
  });
  const names = ['Ana Reyes', 'Ben Cruz', 'Carlo Lim', 'Dina Sy', 'Eli Go', 'Fe Tan'];
  const ps: PlayerDto[] = [];
  for (const name of names)
    ps.push(await ok<PlayerDto>('POST', '/api/players', { name, dojo: 'Metro Ken' }));
  const court = (n: number) => t.courts.find((c) => c.number === n)!.id;
  return { t, div, ps, court };
}

const board = () => ok<CourtBoardDto[]>('GET', '/api/courts/board');
const queueOf = async (courtNumber: number) =>
  (await board()).find((b) => b.court.number === courtNumber)!.queue;

describe('tournament setup', () => {
  it('starts empty and asks for a tournament before anything else', async () => {
    await start();
    expect(await ok('GET', '/api/tournament')).toBeNull();
    const r = await api('POST', '/api/players', { name: 'Ana' });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ ok: false, error: { code: 'NO_TOURNAMENT' } });
  });

  it('creates a tournament with numbered courts, defaulting to 4', async () => {
    await start();
    const t = await ok<TournamentDto>('POST', '/api/tournament', { name: 'Nationals' });
    expect(t.courts.map((c) => c.number)).toEqual([1, 2, 3, 4]);
    expect(t.pinRequired).toBe(false);
  });

  it('adds courts, and only removes courts without matches', async () => {
    await start();
    const { div, ps, court } = await setup();
    const t = await ok<TournamentDto>('PATCH', '/api/tournament', { courtCount: 6 });
    expect(t.courts).toHaveLength(6);
    await ok('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[0]!.id,
      whitePlayerId: ps[1]!.id,
      courtId: court(4),
    });
    const blocked = await api('PATCH', '/api/tournament', { courtCount: 3 });
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ error: { code: 'COURT_IN_USE' } });
    expect((await ok<TournamentDto>('GET', '/api/tournament')).courts).toHaveLength(6);
    expect(
      (await ok<TournamentDto>('PATCH', '/api/tournament', { courtCount: 4 })).courts,
    ).toHaveLength(4);
  });

  it('returns readable validation errors, including for malformed JSON', async () => {
    await start();
    const r = await api('POST', '/api/tournament', { name: '', courtCount: 99 });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ error: { code: 'VALIDATION' } });
    const bad = await app.fastify.inject({
      method: 'POST',
      url: '/api/tournament',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});

describe('players', () => {
  it('detects duplicates by name and dojo, and allows an explicit override', async () => {
    await start();
    await setup();
    const dup = await api('POST', '/api/players', { name: '  ana  REYES', dojo: 'metro ken' });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({
      error: { code: 'DUPLICATE_PLAYER', existing: { name: 'Ana Reyes' } },
    });
    // Same name at another dojo is a different person.
    await ok('POST', '/api/players', { name: 'Ana Reyes', dojo: 'Cebu Kendo' });
    await ok('POST', '/api/players', {
      name: 'Ana Reyes',
      dojo: 'Metro Ken',
      allowDuplicate: true,
    });
    expect(
      (await ok<PlayerDto[]>('GET', '/api/players')).filter((p) => p.name === 'Ana Reyes'),
    ).toHaveLength(3);
  });

  it('edits a player and refuses to delete one who is in a match', async () => {
    await start();
    const { div, ps } = await setup();
    const edited = await ok<PlayerDto>('PUT', `/api/players/${ps[0]!.id}`, {
      name: 'Ana Reyes-Santos',
      dojo: 'Metro Ken',
      rank: '3 dan',
    });
    expect(edited).toMatchObject({ name: 'Ana Reyes-Santos', rank: '3 dan', notes: null });

    await ok('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[0]!.id,
      whitePlayerId: ps[1]!.id,
    });
    const blocked = await api('DELETE', `/api/players/${ps[0]!.id}`);
    expect(blocked.body).toMatchObject({ error: { code: 'PLAYER_IN_MATCHES' } });
    await ok('DELETE', `/api/players/${ps[5]!.id}`);
    const list = await ok<PlayerDto[]>('GET', '/api/players');
    expect(list.find((p) => p.id === ps[0]!.id)?.matchCount).toBe(1);
    expect(list.find((p) => p.id === ps[5]!.id)).toBeUndefined();
  });
});

describe('matches and court queues', () => {
  it('numbers matches and queues them in order with the head on deck', async () => {
    await start();
    const { div, ps, court } = await setup();
    const m1 = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[0]!.id,
      whitePlayerId: ps[1]!.id,
      courtId: court(2),
    });
    const m2 = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[2]!.id,
      whitePlayerId: ps[3]!.id,
      courtId: court(2),
    });
    const unassigned = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[4]!.id,
      whitePlayerId: ps[5]!.id,
    });
    expect([m1.matchNumber, m2.matchNumber, unassigned.matchNumber]).toEqual([1, 2, 3]);
    expect(m1).toMatchObject({
      courtNumber: 2,
      divisionName: 'Men Open',
      red: { name: 'Ana Reyes' },
    });
    expect(unassigned).toMatchObject({ courtId: null, queuePosition: null });

    const q = await queueOf(2);
    expect(q.map((m) => [m.id, m.status])).toEqual([
      [m1.id, 'on_deck'],
      [m2.id, 'scheduled'],
    ]);
  });

  it('reorders a queue, rejecting a stale order', async () => {
    await start();
    const { div, ps, court } = await setup();
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const m = await ok<AdminMatchDto>('POST', '/api/matches', {
        divisionId: div.id,
        redPlayerId: ps[i * 2]!.id,
        whitePlayerId: ps[i * 2 + 1]!.id,
        courtId: court(1),
      });
      ids.push(m.id);
    }
    await ok('PUT', `/api/courts/${court(1)}/queue`, { matchIds: [ids[2], ids[0], ids[1]] });
    const q = await queueOf(1);
    expect(q.map((m) => m.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect(q[0]!.status).toBe('on_deck');

    const stale = await api('PUT', `/api/courts/${court(1)}/queue`, { matchIds: [ids[0], ids[1]] });
    expect(stale.body).toMatchObject({ error: { code: 'QUEUE_CHANGED' } });
  });

  it('moves a match between courts and renumbers both queues', async () => {
    await start();
    const { div, ps, court } = await setup();
    const a = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[0]!.id,
      whitePlayerId: ps[1]!.id,
      courtId: court(1),
    });
    const b = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[2]!.id,
      whitePlayerId: ps[3]!.id,
      courtId: court(1),
    });
    const moved = await ok<AdminMatchDto>('POST', `/api/matches/${a.id}/court`, {
      courtId: court(3),
    });
    expect(moved).toMatchObject({ courtNumber: 3, queuePosition: 0, status: 'on_deck' });
    expect((await queueOf(1)).map((m) => [m.id, m.status])).toEqual([[b.id, 'on_deck']]);
    const unassigned = await ok<AdminMatchDto>('POST', `/api/matches/${b.id}/court`, {
      courtId: null,
    });
    expect(unassigned).toMatchObject({ courtId: null, status: 'scheduled' });
    expect(await queueOf(1)).toEqual([]);
  });

  it('lets an operator load the next match, then protects it from admin changes', async () => {
    await start();
    const { div, ps, court } = await setup();
    const first = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[0]!.id,
      whitePlayerId: ps[1]!.id,
      courtId: court(1),
    });
    const second = await ok<AdminMatchDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[2]!.id,
      whitePlayerId: ps[3]!.id,
      courtId: court(1),
    });

    const op: Client = connect(url, { transports: ['websocket'], reconnection: false });
    clients.push(op);
    const joined = await op.emitWithAck('court:join', { courtNumber: 1, role: 'operator' });
    expect(joined.ok && joined.data.queue.map((m) => m.id)).toEqual([first.id, second.id]);
    expect(
      await op.emitWithAck('match:load', { matchId: first.id, clientCmdId: 'load-cmd-0001' }),
    ).toMatchObject({
      ok: true,
    });

    const b = (await board()).find((x) => x.court.number === 1)!;
    expect(b.current).toMatchObject({ match: { id: first.id }, progress: 'ready' });
    expect(b.queue.map((m) => [m.id, m.status])).toEqual([[second.id, 'on_deck']]);
    // The loaded match uses its division's rules.
    const snap = await op.emitWithAck('court:join', { courtNumber: 1, role: 'operator' });
    expect(snap.ok && snap.data.current?.state.rules.matchTimeMs).toBe(180_000);

    expect((await api('DELETE', `/api/matches/${first.id}`)).body).toMatchObject({
      error: { code: 'MATCH_STARTED' },
    });
    expect(
      (await api('POST', `/api/matches/${first.id}/court`, { courtId: court(2) })).body,
    ).toMatchObject({
      error: { code: 'MATCH_STARTED' },
    });
    await ok('DELETE', `/api/matches/${second.id}`);
    expect(await queueOf(1)).toEqual([]);
  });

  it('pushes queue changes to court screens and nudges admin screens', async () => {
    await start();
    const { div, ps, court } = await setup();
    const display: Client = connect(url, { transports: ['websocket'], reconnection: false });
    const admin: Client = connect(url, { transports: ['websocket'], reconnection: false });
    clients.push(display, admin);
    await display.emitWithAck('court:join', { courtNumber: 3, role: 'display' });
    expect(await admin.emitWithAck('admin:join', { pin: null })).toEqual({
      ok: true,
      data: undefined,
    });

    const gotState = new Promise((resolve) => display.once('court:state', resolve));
    const gotNudge = new Promise((resolve) => admin.once('admin:changed', () => resolve(true)));
    await ok('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: ps[0]!.id,
      whitePlayerId: ps[1]!.id,
      courtId: court(3),
    });
    expect(await gotState).toMatchObject({ queue: [{ red: { name: 'Ana Reyes' } }] });
    expect(await gotNudge).toBe(true);
  });

  it('tells court screens to rejoin when the courts change', async () => {
    await start();
    await setup();
    const display: Client = connect(url, { transports: ['websocket'], reconnection: false });
    clients.push(display);
    await display.emitWithAck('court:join', { courtNumber: 1, role: 'display' });
    const rejoin = new Promise((resolve) => display.once('court:rejoin', () => resolve(true)));
    await ok('POST', '/api/tournament', { name: 'Day 2', courtCount: 2 });
    expect(await rejoin).toBe(true);
  });
});

describe('admin PIN', () => {
  it('protects changes but leaves reads open', async () => {
    await start('4321');
    expect((await api('POST', '/api/tournament', { name: 'X' })).status).toBe(401);
    expect(
      (await api('POST', '/api/tournament', { name: 'X' }, { [PIN_HEADER]: '0000' })).status,
    ).toBe(401);
    const created = await api<TournamentDto>(
      'POST',
      '/api/tournament',
      { name: 'X' },
      { [PIN_HEADER]: '4321' },
    );
    expect(created.status).toBe(200);
    const t = await ok<TournamentDto>('GET', '/api/tournament');
    expect(t.pinRequired).toBe(true);

    const s: Client = connect(url, { transports: ['websocket'], reconnection: false });
    clients.push(s);
    expect(await s.emitWithAck('admin:join', { pin: 'nope' })).toMatchObject({
      error: { code: 'BAD_PIN' },
    });
    expect(await s.emitWithAck('admin:join', { pin: '4321' })).toMatchObject({ ok: true });
  });
});
