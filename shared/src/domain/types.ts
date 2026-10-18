export const SIDES = ['red', 'white'] as const;
/** Red is aka, white is shiro. */
export type Side = (typeof SIDES)[number];

export const opponentOf = (side: Side): Side => (side === 'red' ? 'white' : 'red');

export const TECHNIQUES = ['men', 'kote', 'do', 'tsuki'] as const;
export type Technique = (typeof TECHNIQUES)[number];

/** A point is either a scoring technique or awarded because the opponent reached a hansoku threshold. */
export type PointKind = Technique | 'hansoku';

/**
 * How a match was won.
 * - points:   a side reached `pointsToWin`
 * - time:     a side led when regulation (or limited encho) time expired
 * - encho:    first point in encho
 * - decision: operator declared a winner (hantei) with a reason
 * - forfeit:  withdrawal, injury, no-show (kiken / fusenshou)
 * - bye:      bracket bye, no match played
 * - admin:    result set or corrected by an admin edit
 */
export const RESULT_TYPES = [
  'points',
  'time',
  'encho',
  'decision',
  'forfeit',
  'bye',
  'admin',
] as const;
export type ResultType = (typeof RESULT_TYPES)[number];

export const DECLARABLE_RESULT_TYPES = ['decision', 'forfeit'] as const;
export type DeclarableResultType = (typeof DECLARABLE_RESULT_TYPES)[number];

/** Only individual matches in the MVP; team formats add bouts later. */
export const MATCH_FORMATS = ['individual'] as const;
export type MatchFormat = (typeof MATCH_FORMATS)[number];

export const MATCH_STATUSES = ['scheduled', 'on_deck', 'in_progress', 'completed'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export type Phase = 'regulation' | 'encho';

export interface Outcome {
  winner: Side;
  resultType: ResultType;
  reason: string | null;
}
