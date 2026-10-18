import {
  projectMatch,
  type CourtInfo,
  type CourtSnapshot,
  type MatchState,
  type MatchSummary,
} from '@kendo/shared';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../db/client.js';
import { loadMatchEvents } from '../db/event-store.js';
import { courts, divisionEntries, divisions, matches, players, tournaments } from '../db/schema.js';

/** The MVP runs one tournament at a time: the most recently created one. */
export function currentTournamentId(db: Db): number | null {
  const row = db
    .select({ id: tournaments.id })
    .from(tournaments)
    .orderBy(desc(tournaments.id))
    .limit(1)
    .get();
  return row?.id ?? null;
}

export function findCourtByNumber(db: Db, courtNumber: number): CourtInfo | null {
  const tournamentId = currentTournamentId(db);
  if (tournamentId === null) return null;
  const row = db
    .select({ id: courts.id, number: courts.number, name: courts.name })
    .from(courts)
    .where(and(eq(courts.tournamentId, tournamentId), eq(courts.number, courtNumber)))
    .get();
  return row ?? null;
}

const redEntry = alias(divisionEntries, 'red_entry');
const whiteEntry = alias(divisionEntries, 'white_entry');
const redPlayer = alias(players, 'red_player');
const whitePlayer = alias(players, 'white_player');

function selectSummaries(db: Db, where: SQL | undefined) {
  return db
    .select({
      id: matches.id,
      matchNumber: matches.matchNumber,
      divisionName: divisions.name,
      round: matches.round,
      status: matches.status,
      redEntryId: matches.redEntryId,
      redName: redPlayer.name,
      redDojo: redPlayer.dojo,
      whiteEntryId: matches.whiteEntryId,
      whiteName: whitePlayer.name,
      whiteDojo: whitePlayer.dojo,
    })
    .from(matches)
    .leftJoin(divisions, eq(divisions.id, matches.divisionId))
    .leftJoin(redEntry, eq(redEntry.id, matches.redEntryId))
    .leftJoin(redPlayer, eq(redPlayer.id, redEntry.playerId))
    .leftJoin(whiteEntry, eq(whiteEntry.id, matches.whiteEntryId))
    .leftJoin(whitePlayer, eq(whitePlayer.id, whiteEntry.playerId))
    .where(where)
    .orderBy(sql`${matches.queuePosition} is null`, asc(matches.queuePosition), asc(matches.id))
    .all()
    .map((r): MatchSummary => ({
      id: r.id,
      matchNumber: r.matchNumber,
      divisionName: r.divisionName,
      round: r.round,
      status: r.status,
      red:
        r.redEntryId !== null && r.redName !== null
          ? { entryId: r.redEntryId, name: r.redName, dojo: r.redDojo ?? '' }
          : null,
      white:
        r.whiteEntryId !== null && r.whiteName !== null
          ? { entryId: r.whiteEntryId, name: r.whiteName, dojo: r.whiteDojo ?? '' }
          : null,
    }));
}

export function matchSummary(db: Db, matchId: number): MatchSummary | null {
  return selectSummaries(db, eq(matches.id, matchId))[0] ?? null;
}

export function courtQueue(db: Db, courtId: number): MatchSummary[] {
  return selectSummaries(
    db,
    and(eq(matches.courtId, courtId), inArray(matches.status, ['scheduled', 'on_deck'])),
  );
}

/** Cached projection if present, otherwise a replay of the log. */
export function matchState(db: Db, matchId: number): MatchState {
  const row = db
    .select({ stateJson: matches.stateJson })
    .from(matches)
    .where(eq(matches.id, matchId))
    .get();
  if (row?.stateJson) return JSON.parse(row.stateJson) as MatchState;
  return projectMatch(loadMatchEvents(db, matchId));
}

export function courtSnapshot(db: Db, courtId: number, now: number): CourtSnapshot | null {
  const court = db.select().from(courts).where(eq(courts.id, courtId)).get();
  if (!court) return null;
  const summary = court.currentMatchId !== null ? matchSummary(db, court.currentMatchId) : null;
  return {
    court: { id: court.id, number: court.number, name: court.name },
    current: summary ? { match: summary, state: matchState(db, summary.id) } : null,
    queue: courtQueue(db, court.id),
    serverNow: now,
  };
}
