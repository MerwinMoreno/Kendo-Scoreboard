import {
  projectMatch,
  roundLabel,
  type AdminMatchDto,
  type CourtInfo,
  type CourtSnapshot,
  type MatchState,
  type MatchSummary,
} from '@kendo/shared';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db, Executor } from '../db/client.js';
import { loadMatchEvents } from '../db/event-store.js';
import {
  brackets,
  courts,
  divisionEntries,
  divisions,
  matches,
  players,
  tournaments,
} from '../db/schema.js';

/**
 * One tournament runs at a time: the most recently created or reopened one (ties, e.g.
 * data from before reopening existed, go to the newest).
 */
export function currentTournamentId(db: Executor): number | null {
  const row = db
    .select({ id: tournaments.id })
    .from(tournaments)
    .orderBy(desc(tournaments.activatedAt), desc(tournaments.id))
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

/** Matches with player, division and court details, in queue order. */
export function selectMatches(db: Executor, where: SQL | undefined): AdminMatchDto[] {
  return db
    .select({
      id: matches.id,
      matchNumber: matches.matchNumber,
      divisionId: matches.divisionId,
      divisionName: divisions.name,
      bracketId: matches.bracketId,
      bracketSize: brackets.size,
      round: matches.round,
      slot: matches.slot,
      status: matches.status,
      courtId: matches.courtId,
      courtNumber: courts.number,
      queuePosition: matches.queuePosition,
      winnerSide: matches.winnerSide,
      resultType: matches.resultType,
      completedAt: matches.completedAt,
      redEntryId: matches.redEntryId,
      redPlayerId: redPlayer.id,
      redName: redPlayer.name,
      redDojo: redPlayer.dojo,
      whiteEntryId: matches.whiteEntryId,
      whitePlayerId: whitePlayer.id,
      whiteName: whitePlayer.name,
      whiteDojo: whitePlayer.dojo,
    })
    .from(matches)
    .leftJoin(divisions, eq(divisions.id, matches.divisionId))
    .leftJoin(brackets, eq(brackets.id, matches.bracketId))
    .leftJoin(courts, eq(courts.id, matches.courtId))
    .leftJoin(redEntry, eq(redEntry.id, matches.redEntryId))
    .leftJoin(redPlayer, eq(redPlayer.id, redEntry.playerId))
    .leftJoin(whiteEntry, eq(whiteEntry.id, matches.whiteEntryId))
    .leftJoin(whitePlayer, eq(whitePlayer.id, whiteEntry.playerId))
    .where(where)
    .orderBy(sql`${matches.queuePosition} is null`, asc(matches.queuePosition), asc(matches.id))
    .all()
    .map((r): AdminMatchDto => ({
      id: r.id,
      matchNumber: r.matchNumber,
      divisionId: r.divisionId,
      divisionName: r.divisionName,
      bracketId: r.bracketId,
      round: r.round,
      roundLabel:
        r.round !== null && r.bracketSize !== null
          ? roundLabel(r.round, Math.log2(r.bracketSize))
          : null,
      slot: r.slot,
      started: (r.status === 'in_progress' || r.status === 'completed') && r.resultType !== 'bye',
      status: r.status,
      courtId: r.courtId,
      courtNumber: r.courtNumber,
      queuePosition: r.queuePosition,
      winnerSide: r.winnerSide,
      resultType: r.resultType,
      completedAt: r.completedAt,
      red:
        r.redEntryId !== null && r.redName !== null && r.redPlayerId !== null
          ? {
              entryId: r.redEntryId,
              playerId: r.redPlayerId,
              name: r.redName,
              dojo: r.redDojo ?? '',
            }
          : null,
      white:
        r.whiteEntryId !== null && r.whiteName !== null && r.whitePlayerId !== null
          ? {
              entryId: r.whiteEntryId,
              playerId: r.whitePlayerId,
              name: r.whiteName,
              dojo: r.whiteDojo ?? '',
            }
          : null,
    }));
}

/** Screens only need the summary; keep socket payloads small. */
const toSummary = (m: AdminMatchDto): MatchSummary => ({
  id: m.id,
  matchNumber: m.matchNumber,
  divisionName: m.divisionName,
  round: m.round,
  roundLabel: m.roundLabel,
  status: m.status,
  red: m.red,
  white: m.white,
});

export function matchSummary(db: Db, matchId: number): MatchSummary | null {
  const m = selectMatches(db, eq(matches.id, matchId))[0];
  return m ? toSummary(m) : null;
}

export const waitingOnCourt = (courtId: number) =>
  and(eq(matches.courtId, courtId), inArray(matches.status, ['scheduled', 'on_deck']));

export function courtQueue(db: Db, courtId: number): MatchSummary[] {
  return selectMatches(db, waitingOnCourt(courtId)).map(toSummary);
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
