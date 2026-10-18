import {
  DEFAULT_RULES,
  activeBout,
  decide,
  msUntilExpiry,
  projectMatch,
  rulesConfigSchema,
  type Ack,
  type ErrorInfo,
  type MatchCommand,
  type MatchState,
  type OperatorCommand,
  type RulesConfig,
} from '@kendo/shared';
import { eq, isNotNull } from 'drizzle-orm';
import type { Db, Executor } from '../db/client.js';
import { appendMatchEvents, hasCommand, loadMatchEvents } from '../db/event-store.js';
import { courts, divisions, matches } from '../db/schema.js';
import { matchState } from './court-queries.js';
import { normalizeQueue } from './queue.js';

export interface MatchServiceOptions {
  /** Called after any change to a court, so it can be broadcast. */
  onCourtChanged: (courtId: number) => void;
  now?: () => number;
  log?: { error: (obj: unknown, msg?: string) => void };
}

const err = (code: ErrorInfo['code'], message: string): Ack => ({
  ok: false,
  error: { code, message },
});
const OK: Ack = { ok: true, data: undefined };

/** Map a wire command onto the decider's command type. */
function toMatchCommand(cmd: OperatorCommand): MatchCommand {
  switch (cmd.type) {
    case 'score':
      return { type: 'score', side: cmd.side, technique: cmd.technique };
    case 'hansoku':
      return { type: 'hansoku', side: cmd.side };
    case 'adjustTime':
      return { type: 'adjustTime', deltaMs: cmd.deltaMs };
    case 'setTime':
      return { type: 'setTime', ms: cmd.ms };
    case 'declareWinner':
      return {
        type: 'declareWinner',
        side: cmd.side,
        resultType: cmd.resultType,
        reason: cmd.reason,
      };
    case 'startTimer':
    case 'stopTimer':
    case 'undo':
    case 'startEncho':
    case 'completeMatch':
      return { type: cmd.type };
  }
}

/**
 * Owns all match state changes: validate (decide) → persist (one transaction) →
 * schedule timer expiry → notify. Node runs this synchronously, so commands for a
 * match are naturally serialized.
 */
export class MatchService {
  private readonly expiryTimers = new Map<number, NodeJS.Timeout>();
  private readonly now: () => number;

  constructor(
    private readonly db: Db,
    private readonly opts: MatchServiceOptions,
  ) {
    this.now = opts.now ?? Date.now;
  }

  /** Load a queued match onto its court. */
  loadMatch(courtId: number, matchId: number, clientCmdId: string): Ack {
    const court = this.db.select().from(courts).where(eq(courts.id, courtId)).get();
    if (!court) return err('COURT_NOT_FOUND', 'Court not found');
    const match = this.db.select().from(matches).where(eq(matches.id, matchId)).get();
    if (!match) return err('MATCH_NOT_FOUND', 'Match not found');
    // A retried load (e.g. the ack was lost to a reconnect) succeeds without new events.
    if (hasCommand(this.db, matchId, clientCmdId)) return OK;
    if (match.courtId !== courtId)
      return err('WRONG_MATCH', 'That match is not queued on this court');
    if (match.status === 'completed' || match.status === 'in_progress') {
      return err('WRONG_MATCH', 'That match is not waiting to be played');
    }
    if (court.currentMatchId !== null) {
      const current = this.db
        .select({ status: matches.status })
        .from(matches)
        .where(eq(matches.id, court.currentMatchId))
        .get();
      if (current && current.status !== 'completed') {
        return err('COURT_BUSY', 'Finish the current match before loading another');
      }
    }
    return this.apply(
      matchId,
      courtId,
      { type: 'load', rules: this.rulesFor(match.divisionId), courtId },
      clientCmdId,
    );
  }

  /** Run an operator command against the match currently loaded on the court. */
  execute(courtId: number, cmd: OperatorCommand): Ack {
    const court = this.db.select().from(courts).where(eq(courts.id, courtId)).get();
    if (!court) return err('COURT_NOT_FOUND', 'Court not found');
    if (court.currentMatchId !== cmd.matchId) {
      return err('WRONG_MATCH', 'That match is no longer loaded on this court');
    }
    if (hasCommand(this.db, cmd.matchId, cmd.clientCmdId)) return OK;
    return this.apply(cmd.matchId, courtId, toMatchCommand(cmd), cmd.clientCmdId);
  }

  /** Re-arm expiry timers after a restart; expires any timer that ran out while down. */
  recoverTimers(): void {
    const loaded = this.db
      .select({ courtId: courts.id, matchId: courts.currentMatchId })
      .from(courts)
      .where(isNotNull(courts.currentMatchId))
      .all();
    for (const { courtId, matchId } of loaded) {
      if (matchId !== null) this.scheduleExpiry(matchId, courtId, matchState(this.db, matchId));
    }
  }

  dispose(): void {
    for (const t of this.expiryTimers.values()) clearTimeout(t);
    this.expiryTimers.clear();
  }

  private rulesFor(divisionId: number | null): RulesConfig {
    if (divisionId === null) return DEFAULT_RULES;
    const row = this.db
      .select({ rulesJson: divisions.rulesJson })
      .from(divisions)
      .where(eq(divisions.id, divisionId))
      .get();
    const parsed = rulesConfigSchema.safeParse(row ? JSON.parse(row.rulesJson) : {});
    return parsed.success ? parsed.data : DEFAULT_RULES;
  }

  private apply(
    matchId: number,
    courtId: number,
    cmd: MatchCommand,
    clientCmdId: string | null,
  ): Ack {
    const now = this.now();
    const state = projectMatch(loadMatchEvents(this.db, matchId));
    const result = decide(state, cmd, now);
    if (!result.ok) return { ok: false, error: result.error };

    const next = appendMatchEvents(this.db, matchId, result.events, {
      courtId,
      clientCmdId,
      afterAppend: (tx, s, events) => syncMatchRow(tx, matchId, courtId, s, events, now),
    });
    this.scheduleExpiry(matchId, courtId, next);
    this.opts.onCourtChanged(courtId);
    return OK;
  }

  private scheduleExpiry(matchId: number, courtId: number, state: MatchState): void {
    const existing = this.expiryTimers.get(matchId);
    if (existing) clearTimeout(existing);
    this.expiryTimers.delete(matchId);

    const bout = activeBout(state);
    if (!bout || state.completed) return;
    const ms = msUntilExpiry(bout.timer, this.now());
    if (ms === null) return;

    const timer = setTimeout(() => {
      this.expiryTimers.delete(matchId);
      try {
        const res = this.apply(matchId, courtId, { type: 'expireTimer' }, null);
        // Fired a hair early (timer granularity): try again shortly.
        if (!res.ok && res.error.code === 'NOT_EXPIRED') {
          this.scheduleExpiry(matchId, courtId, matchState(this.db, matchId));
        }
      } catch (e) {
        this.opts.log?.error(e, 'timer expiry failed');
      }
    }, ms + 5);
    timer.unref();
    this.expiryTimers.set(matchId, timer);
  }
}

/** Keep the matches/courts rows in step with lifecycle events, inside the append transaction. */
function syncMatchRow(
  tx: Executor,
  matchId: number,
  courtId: number,
  state: MatchState,
  events: readonly { type: string }[],
  now: number,
): void {
  if (events.some((e) => e.type === 'match_loaded')) {
    tx.update(matches)
      .set({ status: 'in_progress', queuePosition: null })
      .where(eq(matches.id, matchId))
      .run();
    tx.update(courts).set({ currentMatchId: matchId }).where(eq(courts.id, courtId)).run();
    normalizeQueue(tx, courtId);
  }
  const outcome = state.override ?? state.finalOutcome;
  if (state.completed && outcome) {
    tx.update(matches)
      .set({
        status: 'completed',
        winnerSide: outcome.winner,
        resultType: outcome.resultType,
        completedAt: now,
      })
      .where(eq(matches.id, matchId))
      .run();
  }
}
