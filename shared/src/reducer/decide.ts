import type { RulesConfig } from '../domain/rules.js';
import {
  opponentOf,
  type DeclarableResultType,
  type Outcome,
  type Side,
  type Technique,
} from '../domain/types.js';
import type { EventType, MatchEvent, MatchEventOf } from '../events/events.js';
import { isTimerAtZero, timerValueMs } from '../timer/timer.js';
import { activeBout, boutOutcome, canStartEncho, isDecisive, matchOutcome } from './selectors.js';
import type { MatchState } from './state.js';

/** Commands understood by the decider. Wire commands are mapped onto these by the server. */
export type MatchCommand =
  | { type: 'load'; rules: RulesConfig; courtId: number | null }
  | { type: 'score'; side: Side; technique: Technique }
  | { type: 'hansoku'; side: Side }
  | { type: 'startTimer' }
  | { type: 'stopTimer' }
  /** Issued by the server's expiry scheduler, never by a client. */
  | { type: 'expireTimer' }
  | { type: 'adjustTime'; deltaMs: number }
  | { type: 'setTime'; ms: number }
  | { type: 'undo' }
  | { type: 'startEncho' }
  | { type: 'declareWinner'; side: Side; resultType: DeclarableResultType; reason: string }
  | { type: 'completeMatch' }
  | { type: 'adminSetResult'; outcome: Outcome; note: string }
  /** Log a change of competitors; the match row itself is updated by the server. */
  | { type: 'adminSetPlayers'; before: EntryPair; after: EntryPair; note: string };

export interface EntryPair {
  red: number | null;
  white: number | null;
}

export type DecideErrorCode =
  | 'NOT_LOADED'
  | 'ALREADY_LOADED'
  | 'MATCH_COMPLETED'
  | 'MATCH_DECIDED'
  | 'TIMER_RUNNING'
  | 'TIMER_NOT_RUNNING'
  | 'TIME_EXPIRED'
  | 'NOT_EXPIRED'
  | 'NOTHING_TO_UNDO'
  | 'ENCHO_NOT_ALLOWED'
  | 'NO_OUTCOME'
  | 'MATCH_STARTED'
  | 'INVALID';

export interface DecideError {
  code: DecideErrorCode;
  message: string;
}

export type DecideResult = { ok: true; events: MatchEvent[] } | { ok: false; error: DecideError };

const fail = (code: DecideErrorCode, message: string): DecideResult => ({
  ok: false,
  error: { code, message },
});

/** Builds events with consecutive seqs, all stamped with the same server time. */
class EventBatch {
  readonly events: MatchEvent[] = [];
  constructor(
    private nextSeq: number,
    private readonly at: number,
    private readonly boutIndex: number,
  ) {}

  add<T extends EventType>(
    type: T,
    payload: MatchEventOf<T>['payload'],
    causedBySeq: number | null = null,
  ): number {
    const seq = this.nextSeq++;
    this.events.push({
      seq,
      at: this.at,
      boutIndex: this.boutIndex,
      causedBySeq,
      type,
      payload,
    } as MatchEvent);
    return seq;
  }

  result(): DecideResult {
    return { ok: true, events: this.events };
  }
}

/**
 * Validate a command against the current state and return the events to append.
 * Pure: the caller persists the events and re-projects state. `now` is server time.
 */
export function decide(state: MatchState, cmd: MatchCommand, now: number): DecideResult {
  const batch = new EventBatch(state.lastSeq + 1, now, state.activeBout);

  if (cmd.type === 'adminSetResult') {
    batch.add('admin_edit', { kind: 'set_result', outcome: cmd.outcome, note: cmd.note });
    return batch.result();
  }

  if (cmd.type === 'adminSetPlayers') {
    if (state.loaded || state.completed || state.override) {
      return fail('MATCH_STARTED', 'Players can only be changed before the match is loaded');
    }
    batch.add('admin_edit', {
      kind: 'players_changed',
      before: cmd.before,
      after: cmd.after,
      note: cmd.note,
    });
    return batch.result();
  }

  if (cmd.type === 'load') {
    if (state.completed || state.override)
      return fail('MATCH_COMPLETED', 'Match is already completed');
    if (state.loaded) return fail('ALREADY_LOADED', 'Match is already loaded');
    batch.add('match_loaded', { rules: cmd.rules, courtId: cmd.courtId });
    return batch.result();
  }

  const bout = activeBout(state);
  if (!state.loaded || !bout) return fail('NOT_LOADED', 'No match is loaded');
  if (state.completed || state.override)
    return fail('MATCH_COMPLETED', 'Match is already completed');

  const outcome = boutOutcome(bout, state.rules);
  const stopIfRunning = () => {
    if (bout.timer.running) batch.add('timer_stopped', {});
  };

  switch (cmd.type) {
    case 'score': {
      if (isDecisive(outcome)) return fail('MATCH_DECIDED', 'The match already has a winner');
      stopIfRunning();
      batch.add('point_scored', { side: cmd.side, technique: cmd.technique });
      return batch.result();
    }

    case 'hansoku': {
      if (isDecisive(outcome)) return fail('MATCH_DECIDED', 'The match already has a winner');
      stopIfRunning();
      const hansokuSeq = batch.add('hansoku_given', { side: cmd.side });
      const count = bout.hansoku[cmd.side] + 1;
      if (count % state.rules.hansokuPerPoint === 0) {
        batch.add('hansoku_point', { side: opponentOf(cmd.side) }, hansokuSeq);
      }
      return batch.result();
    }

    case 'startTimer': {
      if (bout.timer.running) return fail('TIMER_RUNNING', 'Timer is already running');
      if (isDecisive(outcome)) return fail('MATCH_DECIDED', 'The match already has a winner');
      if (isTimerAtZero(bout.timer, now))
        return fail('TIME_EXPIRED', 'No time left; adjust time first');
      batch.add('timer_started', {});
      return batch.result();
    }

    case 'stopTimer': {
      if (!bout.timer.running) return fail('TIMER_NOT_RUNNING', 'Timer is not running');
      batch.add('timer_stopped', {});
      return batch.result();
    }

    case 'expireTimer': {
      if (!bout.timer.running || !isTimerAtZero(bout.timer, now)) {
        return fail('NOT_EXPIRED', 'Timer has not expired');
      }
      batch.add('timer_expired', {});
      return batch.result();
    }

    case 'adjustTime': {
      if (cmd.deltaMs === 0) return fail('INVALID', 'Adjustment must not be zero');
      if (cmd.deltaMs < 0 && timerValueMs(bout.timer, now) === 0) {
        return fail('INVALID', 'Timer is already at zero');
      }
      batch.add('time_adjusted', { deltaMs: cmd.deltaMs });
      return batch.result();
    }

    case 'setTime': {
      if (cmd.ms < 0) return fail('INVALID', 'Time must not be negative');
      batch.add('time_set', { ms: cmd.ms });
      return batch.result();
    }

    case 'undo': {
      const target = state.undoStack.at(-1);
      if (target === undefined) return fail('NOTHING_TO_UNDO', 'Nothing to undo');
      batch.add('event_undone', { targetSeq: target });
      return batch.result();
    }

    case 'startEncho': {
      if (!canStartEncho(state)) {
        return fail('ENCHO_NOT_ALLOWED', 'Encho needs time expired with tied points');
      }
      batch.add('encho_started', {});
      return batch.result();
    }

    case 'declareWinner': {
      if (isDecisive(outcome)) return fail('MATCH_DECIDED', 'The match already has a winner');
      const reason = cmd.reason.trim();
      if (!reason) return fail('INVALID', 'A reason is required');
      stopIfRunning();
      batch.add('winner_declared', { side: cmd.side, resultType: cmd.resultType, reason });
      return batch.result();
    }

    case 'completeMatch': {
      const final = matchOutcome(state);
      if (!final) return fail('NO_OUTCOME', 'The match has no winner yet');
      stopIfRunning();
      batch.add('match_completed', { outcome: final });
      return batch.result();
    }
  }
}
