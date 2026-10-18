import { DEFAULT_RULES } from '@kendo/shared';
import type { Db } from '../db/client.js';
import { courts, divisionEntries, divisions, matches, players, tournaments } from '../db/schema.js';
import { currentTournamentId } from '../services/court-queries.js';

const DEMO_PLAYERS: [string, string][] = [
  ['Kenji Tanaka', 'Seishin Dojo'],
  ['Maria Santos', 'Manila Kendo Club'],
  ['Hiroshi Sato', 'Mumeishi'],
  ['Ana Reyes', 'Cebu Kendo'],
  ['Takeshi Yamada', 'Seishin Dojo'],
  ['Liza Cruz', 'Davao Kenyukai'],
  ['Daniel Lim', 'Manila Kendo Club'],
  ['Yuki Watanabe', 'Mumeishi'],
];

const normalize = (name: string, dojo: string) =>
  `${name}|${dojo}`.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');

/**
 * Milestone 2 helper: if the database is empty, create a tournament with 4 courts and a
 * few queued matches so the operator and display screens have something to run.
 * Replaced by the admin screens in Milestone 3.
 */
export function seedDemoIfEmpty(db: Db): boolean {
  if (currentTournamentId(db) !== null) return false;
  db.transaction((tx) => {
    const t = tx.insert(tournaments).values({ name: 'Demo Tournament' }).returning().get();
    const courtRows = [1, 2, 3, 4].map((n) =>
      tx.insert(courts).values({ tournamentId: t.id, number: n }).returning().get(),
    );
    const div = tx
      .insert(divisions)
      .values({
        tournamentId: t.id,
        name: 'Open Individual',
        rulesJson: JSON.stringify(DEFAULT_RULES),
      })
      .returning()
      .get();
    const entryIds = DEMO_PLAYERS.map(([name, dojo]) => {
      const p = tx
        .insert(players)
        .values({ tournamentId: t.id, name, dojo, normalizedKey: normalize(name, dojo) })
        .returning()
        .get();
      return tx
        .insert(divisionEntries)
        .values({ divisionId: div.id, playerId: p.id })
        .returning()
        .get().id;
    });
    let matchNumber = 1;
    courtRows.forEach((court, ci) => {
      for (let q = 0; q < 3; q++) {
        const a = entryIds[(ci * 2 + q * 2) % entryIds.length] ?? null;
        const b = entryIds[(ci * 2 + q * 2 + 1) % entryIds.length] ?? null;
        tx.insert(matches)
          .values({
            tournamentId: t.id,
            divisionId: div.id,
            round: 1,
            slot: matchNumber - 1,
            redEntryId: a,
            whiteEntryId: b,
            courtId: court.id,
            queuePosition: q,
            matchNumber: matchNumber++,
          })
          .run();
      }
    });
  });
  return true;
}
