import { asc, eq, sql } from 'drizzle-orm';
import type { Executor } from '../db/client.js';
import { matches } from '../db/schema.js';
import { waitingOnCourt } from './court-queries.js';

/**
 * Renumber a court's waiting matches 0..n-1 (keeping their order) and mark the head
 * `on_deck`, the rest `scheduled`. Call after anything that changes a queue.
 */
export function normalizeQueue(db: Executor, courtId: number): void {
  const waiting = db
    .select({ id: matches.id })
    .from(matches)
    .where(waitingOnCourt(courtId))
    .orderBy(sql`${matches.queuePosition} is null`, asc(matches.queuePosition), asc(matches.id))
    .all();
  waiting.forEach((m, i) => {
    db.update(matches)
      .set({ queuePosition: i, status: i === 0 ? 'on_deck' : 'scheduled' })
      .where(eq(matches.id, m.id))
      .run();
  });
}
