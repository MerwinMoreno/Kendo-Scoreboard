import { parseMatchEvent, projectMatch, type MatchEvent, type MatchState } from '@kendo/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from './client.js';
import { matchEvents, matches } from './schema.js';

export function loadMatchEvents(db: Db, matchId: number): MatchEvent[] {
  const rows = db
    .select()
    .from(matchEvents)
    .where(eq(matchEvents.matchId, matchId))
    .orderBy(asc(matchEvents.seq))
    .all();
  return rows.map((r) =>
    parseMatchEvent({
      seq: r.seq,
      at: r.at,
      boutIndex: r.boutIndex,
      causedBySeq: r.causedBySeq,
      type: r.type,
      payload: JSON.parse(r.payloadJson),
    }),
  );
}

/** True if events for this command were already stored (a retried command). */
export function hasCommand(db: Db, matchId: number, clientCmdId: string): boolean {
  return (
    db
      .select({ id: matchEvents.id })
      .from(matchEvents)
      .where(and(eq(matchEvents.matchId, matchId), eq(matchEvents.clientCmdId, clientCmdId)))
      .limit(1)
      .get() !== undefined
  );
}

export interface AppendOptions {
  courtId: number | null;
  clientCmdId: string | null;
  /** Runs inside the same transaction, after the projection is refreshed. */
  afterAppend?: (tx: Db, state: MatchState, newEvents: readonly MatchEvent[]) => void;
}

/**
 * Append events and refresh the cached projection in one transaction, so the log and
 * `matches.state_json` can never disagree. The unique (match_id, seq) index rejects a
 * batch decided against a stale state. Returns the new projected state.
 */
export function appendMatchEvents(
  db: Db,
  matchId: number,
  newEvents: readonly MatchEvent[],
  opts: AppendOptions,
): MatchState {
  return db.transaction((tx) => {
    for (const e of newEvents) {
      tx.insert(matchEvents)
        .values({
          matchId,
          courtId: opts.courtId,
          seq: e.seq,
          boutIndex: e.boutIndex,
          type: e.type,
          payloadJson: JSON.stringify(e.payload),
          causedBySeq: e.causedBySeq,
          clientCmdId: opts.clientCmdId,
          at: e.at,
        })
        .run();
    }
    const state = projectMatch(loadMatchEvents(tx as unknown as Db, matchId));
    tx.update(matches)
      .set({ stateJson: JSON.stringify(state), lastSeq: state.lastSeq, updatedAt: Date.now() })
      .where(eq(matches.id, matchId))
      .run();
    opts.afterAppend?.(tx as unknown as Db, state, newEvents);
    return state;
  });
}
