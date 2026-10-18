import { eq } from 'drizzle-orm';
import type { Executor } from '../db/client.js';
import { matches } from '../db/schema.js';

type MatchRow = typeof matches.$inferSelect;

export function winnerEntryId(m: Pick<MatchRow, 'winnerSide' | 'redEntryId' | 'whiteEntryId'>) {
  if (m.winnerSide === 'red') return m.redEntryId;
  if (m.winnerSide === 'white') return m.whiteEntryId;
  return null;
}

/**
 * Put a completed match's winner into its next bracket match. Idempotent; a next match
 * that has already been played is never changed (callers check that before correcting a
 * result). Returns the court of the next match, if any, so its screens can refresh.
 */
export function advanceWinner(tx: Executor, matchId: number): number | null {
  const m = tx.select().from(matches).where(eq(matches.id, matchId)).get();
  if (!m || m.status !== 'completed' || m.nextMatchId === null || m.nextSide === null) return null;
  const winner = winnerEntryId(m);
  if (winner === null) return null;

  const next = tx.select().from(matches).where(eq(matches.id, m.nextMatchId)).get();
  if (!next || hasStarted(next)) return null;
  const current = m.nextSide === 'red' ? next.redEntryId : next.whiteEntryId;
  if (current === winner) return next.courtId;

  tx.update(matches)
    .set(m.nextSide === 'red' ? { redEntryId: winner } : { whiteEntryId: winner })
    .where(eq(matches.id, next.id))
    .run();
  return next.courtId;
}

/** Played or being played. Admin edits add events too, so this is not `lastSeq > 0`. */
export const hasStarted = (m: Pick<MatchRow, 'status'>) =>
  m.status === 'in_progress' || m.status === 'completed';
