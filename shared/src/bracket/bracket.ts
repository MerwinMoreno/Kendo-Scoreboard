import type { Side } from '../domain/types.js';

export type SeedingMode = 'random' | 'manual';

export interface BracketEntry {
  entryId: number;
  /** 1 = top seed. Only used in manual mode; unseeded entries fill the remaining places. */
  seed: number | null;
}

export interface PlannedMatch {
  /** 1 = first round. */
  round: number;
  /** 0-based position within the round. */
  slot: number;
  red: number | null;
  white: number | null;
  /** First-round match with only one competitor: they advance without playing. */
  isBye: boolean;
  /** Winner known at generation time (byes only). */
  winner: number | null;
}

export interface BracketPlan {
  /** Power of two ≥ number of entries. */
  size: number;
  rounds: number;
  /** Round-major order: all of round 1, then round 2, ..., then the final. */
  matches: PlannedMatch[];
}

export const MIN_BRACKET_ENTRIES = 2;
export const MAX_BRACKET_ENTRIES = 512;

export function bracketSize(entries: number): number {
  let size = 2;
  while (size < entries) size *= 2;
  return size;
}

/**
 * Standard seeding: the seed number sitting at each first-round position, so that
 * seeds 1 and 2 can only meet in the final, 1–4 not before the semi-finals, and so on.
 * For 8: [1, 8, 4, 5, 2, 7, 3, 6].
 */
export function seedPositions(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Where the winner of (round, slot) goes. */
export function nextSlot(round: number, slot: number): { round: number; slot: number; side: Side } {
  return { round: round + 1, slot: Math.floor(slot / 2), side: slot % 2 === 0 ? 'red' : 'white' };
}

/** "Final", "Semi-final", "Quarter-final", then "Round of 16", "Round of 32"... */
export function roundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semi-final';
  if (fromEnd === 2) return 'Quarter-final';
  return `Round of ${2 ** (fromEnd + 1)}`;
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/**
 * Plan a single-elimination bracket. Byes go to the top seeds (in random mode, to a
 * random set of entries, spread evenly through the draw), and no two byes ever meet.
 * Bye winners are already placed into their round-2 matches.
 */
export function generateBracket(
  entries: readonly BracketEntry[],
  mode: SeedingMode,
  random: () => number = Math.random,
): BracketPlan {
  if (entries.length < MIN_BRACKET_ENTRIES) {
    throw new Error(`A bracket needs at least ${MIN_BRACKET_ENTRIES} entries`);
  }
  if (entries.length > MAX_BRACKET_ENTRIES) {
    throw new Error(`A bracket can have at most ${MAX_BRACKET_ENTRIES} entries`);
  }
  if (new Set(entries.map((e) => e.entryId)).size !== entries.length) {
    throw new Error('Duplicate entry in bracket');
  }

  // Seed order: index 0 is seed 1.
  let order: number[];
  if (mode === 'random') {
    order = shuffle(entries, random).map((e) => e.entryId);
  } else {
    const seeded = entries
      .filter((e) => e.seed !== null)
      .sort((a, b) => (a.seed ?? 0) - (b.seed ?? 0) || a.entryId - b.entryId);
    const unseeded = shuffle(
      entries.filter((e) => e.seed === null),
      random,
    );
    order = [...seeded, ...unseeded].map((e) => e.entryId);
  }

  const size = bracketSize(entries.length);
  const rounds = Math.log2(size);
  const atPosition = seedPositions(size).map((seed) => order[seed - 1] ?? null);

  const matches: PlannedMatch[] = [];
  const byRoundSlot = new Map<string, PlannedMatch>();
  for (let round = 1; round <= rounds; round++) {
    const count = size / 2 ** round;
    for (let slot = 0; slot < count; slot++) {
      const m: PlannedMatch = {
        round,
        slot,
        red: round === 1 ? (atPosition[slot * 2] ?? null) : null,
        white: round === 1 ? (atPosition[slot * 2 + 1] ?? null) : null,
        isBye: false,
        winner: null,
      };
      matches.push(m);
      byRoundSlot.set(`${round}:${slot}`, m);
    }
  }

  for (const m of matches) {
    if (m.round !== 1 || (m.red !== null && m.white !== null)) continue;
    m.isBye = true;
    m.winner = m.red ?? m.white;
    const next = nextSlot(m.round, m.slot);
    const target = byRoundSlot.get(`${next.round}:${next.slot}`);
    if (target) target[next.side] = m.winner;
  }

  return { size, rounds, matches };
}
