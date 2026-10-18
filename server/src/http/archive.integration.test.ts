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

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown) {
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
async function ok<T>(method: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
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
