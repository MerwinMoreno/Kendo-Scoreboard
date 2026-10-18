import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  DivisionDto,
  MatchHistoryDto,
  PlayerDto,
  TournamentDto,
  TournamentSummaryDto,
} from '@kendo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '../app.js';

let dir: string;
let app: App;
let cmd = 0;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'kendo-archive-'));
  app = await createApp({ dbPath: join(dir, 'a.db') });
});

afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call<T>(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) {
  const r = await app.fastify.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  return {
    status: r.statusCode,
    body: r.json() as { ok: boolean; data: T; error?: { code: string } },
  };
}
async function ok<T>(
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<T> {
  const r = await call<T>(method, url, payload);
  if (!r.body.ok) throw new Error(`${url}: ${r.body.error?.code}`);
  return r.body.data;
}

/** Last year's event: two players, one match played and won by Ana. */
async function lastYear() {
  const t = await ok<TournamentDto>('POST', '/api/tournament', {
    name: 'Nationals 2025',
    courtCount: 2,
  });
  await ok('POST', '/api/players/import/commit', {
    csv: 'name,dojo,division\nAna,Metro Ken,Open\nBen,Metro Ken,Open',
  });
  const div = (await ok<DivisionDto[]>('GET', '/api/divisions'))[0]!;
  const [ana, ben] = await ok<PlayerDto[]>('GET', '/api/players');
  const court = t.courts[0]!.id;
  const m = await ok<MatchHistoryDto>('POST', '/api/matches', {
    divisionId: div.id,
    redPlayerId: ana!.id,
    whitePlayerId: ben!.id,
    courtId: court,
  });
  const run = (c: Record<string, unknown>) => {
    const res = app.matches.execute(court, {
      matchId: m.id,
      clientCmdId: `arch-${++cmd}`,
      ...c,
    } as never);
    if (!res.ok) throw new Error(res.error.message);
  };
  app.matches.loadMatch(court, m.id, `arch-${++cmd}`);
  run({ type: 'score', side: 'red', technique: 'men' });
  run({ type: 'score', side: 'red', technique: 'kote' });
  run({ type: 'completeMatch' });
  return { t, div, ana: ana! };
}

describe('tournament archive', () => {
  it('lists every tournament, newest first, with counts and the current one marked', async () => {
    const old = await lastYear();
    await ok('POST', '/api/tournament', { name: 'Nationals 2026' });

    const list = await ok<TournamentSummaryDto[]>('GET', '/api/tournaments');
    expect(list.map((t) => [t.name, t.current])).toEqual([
      ['Nationals 2026', true],
      ['Nationals 2025', false],
    ]);
    expect(list[1]).toMatchObject({
      id: old.t.id,
      courtCount: 2,
      playerCount: 2,
      divisionCount: 1,
      matchCount: 1,
      completedCount: 1,
    });
    expect(list[1]!.createdAt).toEqual(expect.any(Number));
  });

  it('reads a past tournament while the current one stays separate', async () => {
    const old = await lastYear();
    await ok('POST', '/api/tournament', { name: 'Nationals 2026' });

    // The current tournament is empty...
    expect(await ok<MatchHistoryDto[]>('GET', '/api/history')).toEqual([]);
    expect(await ok<PlayerDto[]>('GET', '/api/players')).toEqual([]);

    // ...but last year's results are all still there.
    const t = await ok<TournamentDto>('GET', `/api/tournament?tournament=${old.t.id}`);
    expect(t).toMatchObject({ name: 'Nationals 2025', current: false });
    const history = await ok<MatchHistoryDto[]>('GET', `/api/history?tournament=${old.t.id}`);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ winnerSide: 'red', score: { red: ['M', 'K'] } });
    expect(
      (await ok<PlayerDto[]>('GET', `/api/players?tournament=${old.t.id}`)).map((p) => p.name),
    ).toEqual(['Ana', 'Ben']);
    expect((await ok<DivisionDto[]>('GET', `/api/divisions?tournament=${old.t.id}`))[0]?.name).toBe(
      'Open',
    );

    // Reports and player records work by id regardless of which tournament is current.
    const report = await app.fastify.inject({ url: `/api/divisions/${old.div.id}/report` });
    expect(report.body).toContain('Nationals 2025');
    const ana = await ok<{ wins: number }>('GET', `/api/players/${old.ana.id}/history`);
    expect(ana.wins).toBe(1);
  });

  it('marks the newest tournament as current and 404s unknown ids', async () => {
    const t = await ok<TournamentDto>('POST', '/api/tournament', { name: 'Only' });
    expect(t.current).toBe(true);
    expect((await call('GET', '/api/tournament?tournament=999')).status).toBe(404);
    expect((await call('GET', '/api/history?tournament=999')).status).toBe(404);
    expect((await call('GET', '/api/players?tournament=999')).status).toBe(404);
    expect((await call('GET', '/api/tournament?tournament=abc')).status).toBe(400);
  });
});

describe('reopening and deleting tournaments', () => {
  it('reopens a past tournament as the current one, with its data intact', async () => {
    const old = await lastYear();
    const newer = await ok<TournamentDto>('POST', '/api/tournament', { name: 'Nationals 2026' });

    const reopened = await ok<TournamentDto>('POST', `/api/tournaments/${old.t.id}/reopen`);
    expect(reopened).toMatchObject({ id: old.t.id, current: true });
    expect((await ok<TournamentDto>('GET', '/api/tournament')).name).toBe('Nationals 2025');
    expect(await ok<MatchHistoryDto[]>('GET', '/api/history')).toHaveLength(1);
    const list = await ok<TournamentSummaryDto[]>('GET', '/api/tournaments');
    expect(list.find((t) => t.id === newer.id)?.current).toBe(false);

    // Courts follow the current tournament: the court board is last year's courts again.
    const board = await ok<{ court: { id: number } }[]>('GET', '/api/courts/board');
    expect(board.map((b) => b.court.id)).toEqual(old.t.courts.map((c) => c.id));
    // And switching back works too.
    await ok('POST', `/api/tournaments/${newer.id}/reopen`);
    expect((await ok<TournamentDto>('GET', '/api/tournament')).name).toBe('Nationals 2026');
  });

  it('refuses to switch tournaments while a match is being played', async () => {
    const old = await lastYear();
    const cur = await ok<TournamentDto>('POST', '/api/tournament', { name: 'Nationals 2026' });
    await ok('POST', '/api/players/import/commit', {
      csv: 'name,dojo,division\nCy,X,Open\nDi,X,Open',
    });
    const div = (await ok<DivisionDto[]>('GET', '/api/divisions'))[0]!;
    const [cy, di] = await ok<PlayerDto[]>('GET', '/api/players');
    const m = await ok<MatchHistoryDto>('POST', '/api/matches', {
      divisionId: div.id,
      redPlayerId: cy!.id,
      whitePlayerId: di!.id,
      courtId: cur.courts[2]!.id,
    });
    expect(app.matches.loadMatch(cur.courts[2]!.id, m.id, 'load-live').ok).toBe(true);

    const r = await call('POST', `/api/tournaments/${old.t.id}/reopen`);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: { code: 'MATCHES_IN_PROGRESS' } });
    expect((await call('POST', '/api/tournament', { name: 'Another' })).body).toMatchObject({
      error: { code: 'MATCHES_IN_PROGRESS' },
    });
  });

  it('deletes a past tournament and everything in it, but never the current one', async () => {
    const old = await lastYear();
    const cur = await ok<TournamentDto>('POST', '/api/tournament', { name: 'Nationals 2026' });

    expect((await call('DELETE', `/api/tournaments/${cur.id}`)).body).toMatchObject({
      error: { code: 'TOURNAMENT_CURRENT' },
    });

    await ok('DELETE', `/api/tournaments/${old.t.id}`);
    const list = await ok<TournamentSummaryDto[]>('GET', '/api/tournaments');
    expect(list.map((t) => t.name)).toEqual(['Nationals 2026']);
    expect((await call('GET', `/api/history?tournament=${old.t.id}`)).status).toBe(404);
    expect((await call('GET', `/api/players/${old.ana.id}/history`)).status).toBe(404);

    // Nothing from the old tournament is left behind in any table.
    const db = app.db.$client;
    for (const table of [
      'courts',
      'divisions',
      'players',
      'division_entries',
      'brackets',
      'matches',
      'match_events',
    ]) {
      const n = (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
      const expected = table === 'courts' ? cur.courts.length : 0;
      expect(n, table).toBe(expected);
    }
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });
});
