import type { Side } from '../domain/types.js';

export const SEEDING_MODES = ['manual', 'random', 'positions'] as const;
export type SeedingMode = (typeof SEEDING_MODES)[number];

export interface BracketEntry {
  entryId: number;
  /**
   * manual mode: seed (1 = strongest); unseeded entries fill the remaining places.
   * positions mode: exact place in the draw, top to bottom.
   * random mode: ignored.
   */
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

/** Entry ids in seed order (index 0 is seed 1) for the seeded and random modes. */
function seedOrder(
  entries: readonly BracketEntry[],
  mode: 'random' | 'manual',
  random: () => number,
): number[] {
  if (mode === 'random') return shuffle(entries, random).map((e) => e.entryId);
  const seeded = entries
    .filter((e) => e.seed !== null)
    .sort((a, b) => (a.seed ?? 0) - (b.seed ?? 0) || a.entryId - b.entryId);
  const unseeded = shuffle(
    entries.filter((e) => e.seed === null),
    random,
  );
  return [...seeded, ...unseeded].map((e) => e.entryId);
}

/**
 * Draw order: each entry's number is its exact place on the chart, top to bottom, so
 * 1 meets 2, 3 meets 4, and so on. Unused numbers are byes. Throws a message the admin
 * can act on if the numbers do not make a valid draw.
 */
function drawOrderPositions(entries: readonly BracketEntry[], size: number): (number | null)[] {
  const atPosition: (number | null)[] = Array.from({ length: size }, () => null);
  for (const e of entries) {
    if (e.seed === null) throw new Error('Every player needs a draw position');
    if (e.seed < 1 || e.seed > size) {
      throw new Error(`Draw positions must be between 1 and ${size}`);
    }
    if (atPosition[e.seed - 1] !== null) throw new Error(`Position ${e.seed} is used twice`);
    atPosition[e.seed - 1] = e.entryId;
  }
  for (let i = 0; i < size; i += 2) {
    if (atPosition[i] === null && atPosition[i + 1] === null) {
      throw new Error(
        `Positions ${i + 1} and ${i + 2} are both empty: two byes cannot meet. Move one player into that pair.`,
      );
    }
  }
  return atPosition;
}

/**
 * Plan a single-elimination bracket.
 * - manual: byes go to the top seeds; unseeded entries are drawn at random.
 * - random: a random draw, with byes spread evenly.
 * - positions: the admin's exact draw order (see drawOrderPositions).
 * No two byes ever meet, and bye winners are already placed in their round-2 matches.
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

  const size = bracketSize(entries.length);
  const rounds = Math.log2(size);
  let atPosition: (number | null)[];
  if (mode === 'positions') {
    atPosition = drawOrderPositions(entries, size);
  } else {
    const order = seedOrder(entries, mode, random);
    atPosition = seedPositions(size).map((seed) => order[seed - 1] ?? null);
  }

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
