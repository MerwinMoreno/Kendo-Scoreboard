import { describe, expect, it } from 'vitest';
import {
  bracketSize,
  generateBracket,
  nextSlot,
  roundLabel,
  seedPositions,
  type BracketEntry,
} from './bracket.js';

const entries = (n: number, seeds: (number | null)[] = []): BracketEntry[] =>
  Array.from({ length: n }, (_, i) => ({ entryId: 100 + i, seed: seeds[i] ?? null }));

/** Deterministic PRNG so random draws are reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('bracket helpers', () => {
  it('sizes to the next power of two, minimum 2', () => {
    expect([2, 3, 4, 5, 8, 9, 64, 65].map(bracketSize)).toEqual([2, 4, 4, 8, 8, 16, 64, 128]);
  });

  it('places seeds so the top seeds meet as late as possible', () => {
    expect(seedPositions(2)).toEqual([1, 2]);
    expect(seedPositions(4)).toEqual([1, 4, 2, 3]);
    expect(seedPositions(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    // Every first-round pair sums to size + 1.
    const p = seedPositions(32);
    for (let i = 0; i < 32; i += 2) expect(p[i]! + p[i + 1]!).toBe(33);
    expect(new Set(p).size).toBe(32);
  });

  it('routes winners to the next round', () => {
    expect(nextSlot(1, 0)).toEqual({ round: 2, slot: 0, side: 'red' });
    expect(nextSlot(1, 1)).toEqual({ round: 2, slot: 0, side: 'white' });
    expect(nextSlot(2, 3)).toEqual({ round: 3, slot: 1, side: 'white' });
  });

  it('labels rounds from the final backwards', () => {
    expect([1, 2, 3, 4, 5, 6].map((r) => roundLabel(r, 6))).toEqual([
      'Round of 64',
      'Round of 32',
      'Round of 16',
      'Quarter-final',
      'Semi-final',
      'Final',
    ]);
  });
});

describe('generateBracket', () => {
  it('rejects too few or duplicate entries', () => {
    expect(() => generateBracket(entries(1), 'random')).toThrow(/at least 2/);
    expect(() =>
      generateBracket(
        [
          { entryId: 1, seed: null },
          { entryId: 1, seed: null },
        ],
        'random',
      ),
    ).toThrow(/Duplicate/);
  });

  it('builds a full bracket for a power of two with no byes', () => {
    const plan = generateBracket(entries(8), 'manual');
    expect(plan.size).toBe(8);
    expect(plan.rounds).toBe(3);
    expect(plan.matches.map((m) => m.round)).toEqual([1, 1, 1, 1, 2, 2, 3]);
    expect(plan.matches.filter((m) => m.isBye)).toEqual([]);
  });

  it('gives byes to the top seeds in manual mode', () => {
    // 5 entries, seeds 1..5 = ids 100..104 → bracket of 8 with 3 byes for seeds 1-3.
    const plan = generateBracket(entries(5, [1, 2, 3, 4, 5]), 'manual');
    const r1 = plan.matches.filter((m) => m.round === 1);
    expect(r1.map((m) => [m.red, m.white])).toEqual([
      [100, null], // 1 v (8)
      [103, 104], // 4 v 5
      [101, null], // 2 v (7)
      [102, null], // 3 v (6)
    ]);
    expect(r1.map((m) => m.isBye)).toEqual([true, false, true, true]);
    // Bye winners are already in round 2.
    const r2 = plan.matches.filter((m) => m.round === 2);
    expect(r2.map((m) => [m.red, m.white])).toEqual([
      [100, null], // seed 1 waits for the 4v5 winner
      [101, 102],
    ]);
  });

  it('fills unseeded entries into the places after the seeded ones', () => {
    const plan = generateBracket(entries(4, [null, 1, null, null]), 'manual', rng(1));
    const r1 = plan.matches.filter((m) => m.round === 1);
    // Entry 101 is seed 1 and sits at the top.
    expect(r1[0]?.red).toBe(101);
  });

  it('never pairs two byes and places every entry exactly once', () => {
    for (let n = 2; n <= 70; n++) {
      for (const mode of ['random', 'manual'] as const) {
        const plan = generateBracket(entries(n), mode, rng(n));
        const r1 = plan.matches.filter((m) => m.round === 1);
        const placed = r1.flatMap((m) => [m.red, m.white]).filter((x) => x !== null);
        expect(placed.sort(), `n=${n}`).toEqual(entries(n).map((e) => e.entryId));
        expect(
          r1.every((m) => m.red !== null || m.white !== null),
          `n=${n}`,
        ).toBe(true);
        expect(r1.filter((m) => m.isBye)).toHaveLength(plan.size - n);
        expect(plan.matches).toHaveLength(plan.size - 1);
        // Every bye winner is already waiting in the right round-2 slot.
        for (const m of r1.filter((x) => x.isBye)) {
          const next = nextSlot(1, m.slot);
          const target = plan.matches.find((x) => x.round === 2 && x.slot === next.slot);
          expect(target?.[next.side], `n=${n}`).toBe(m.winner);
        }
      }
    }
  });

  it('spreads byes evenly between the two halves', () => {
    const plan = generateBracket(entries(10), 'manual');
    const r1 = plan.matches.filter((m) => m.round === 1);
    const half = r1.length / 2;
    const top = r1.slice(0, half).filter((m) => m.isBye).length;
    const bottom = r1.slice(half).filter((m) => m.isBye).length;
    expect(top + bottom).toBe(6);
    expect(Math.abs(top - bottom)).toBeLessThanOrEqual(1);
  });

  it('random draws differ by seed but are reproducible', () => {
    const a = generateBracket(entries(16), 'random', rng(1));
    const b = generateBracket(entries(16), 'random', rng(1));
    const c = generateBracket(entries(16), 'random', rng(2));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
});

describe('generateBracket in draw-order mode', () => {
  const positioned = (positions: number[]): BracketEntry[] =>
    positions.map((p, i) => ({ entryId: 100 + i, seed: p }));

  it('places every player exactly where the admin put them, top to bottom', () => {
    const plan = generateBracket(positioned([1, 2, 3, 4, 5, 6, 7, 8]), 'positions');
    const r1 = plan.matches.filter((m) => m.round === 1);
    expect(r1.map((m) => [m.red, m.white])).toEqual([
      [100, 101],
      [102, 103],
      [104, 105],
      [106, 107],
    ]);
  });

  it('turns unused positions into byes', () => {
    // 7 players, position 2 left empty: the player at 1 goes straight to the semi-final.
    const plan = generateBracket(positioned([1, 3, 4, 5, 6, 7, 8]), 'positions');
    const r1 = plan.matches.filter((m) => m.round === 1);
    expect(r1[0]).toMatchObject({ red: 100, white: null, isBye: true, winner: 100 });
    expect(r1.filter((m) => m.isBye)).toHaveLength(1);
    expect(plan.matches.find((m) => m.round === 2 && m.slot === 0)?.red).toBe(100);
  });

  it('explains what is wrong with an invalid draw', () => {
    expect(() =>
      generateBracket(
        [
          { entryId: 1, seed: 1 },
          { entryId: 2, seed: null },
        ],
        'positions',
      ),
    ).toThrow(/needs a draw position/);
    expect(() => generateBracket(positioned([1, 1, 2]), 'positions')).toThrow(
      /Position 1 is used twice/,
    );
    expect(() => generateBracket(positioned([1, 2, 9]), 'positions')).toThrow(/between 1 and 4/);
    expect(() => generateBracket(positioned([1, 2, 3]), 'positions')).not.toThrow();
    expect(() => generateBracket(positioned([1, 3, 5, 7, 8]), 'positions')).not.toThrow();
    // 5 players in 8 places: positions 1 and 2 both empty would make two byes meet.
    expect(() => generateBracket(positioned([3, 4, 5, 6, 7]), 'positions')).toThrow(
      /Positions 1 and 2 are both empty/,
    );
  });

  it('ignores the random source', () => {
    const a = generateBracket(positioned([2, 1, 4, 3]), 'positions', rng(1));
    const b = generateBracket(positioned([2, 1, 4, 3]), 'positions', rng(99));
    expect(a).toEqual(b);
  });
});
