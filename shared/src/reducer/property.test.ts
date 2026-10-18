import { describe, expect, it } from 'vitest';
import { SIDES, TECHNIQUES } from '../domain/types.js';
import { parseMatchEvent } from '../events/events.js';
import { timerValueMs } from '../timer/timer.js';
import type { MatchCommand } from './decide.js';
import { projectMatch } from './project.js';
import { boutOutcome, isDecisive, scoreOf } from './selectors.js';
import { MatchHarness } from './test-harness.js';

/** Small deterministic PRNG (mulberry32) so failures are reproducible from the seed. */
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

function randomCommand(rand: () => number): MatchCommand {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const side = pick(SIDES);
  return pick<() => MatchCommand>([
    () => ({ type: 'score', side, technique: pick(TECHNIQUES) }),
    () => ({ type: 'hansoku', side }),
    () => ({ type: 'startTimer' }),
    () => ({ type: 'stopTimer' }),
    () => ({ type: 'expireTimer' }),
    () => ({ type: 'adjustTime', deltaMs: pick([-30_000, -5_000, 5_000, 30_000]) }),
    () => ({ type: 'setTime', ms: pick([0, 10_000, 60_000]) }),
    () => ({ type: 'undo' }),
    () => ({ type: 'undo' }),
    () => ({ type: 'startEncho' }),
    () => ({ type: 'declareWinner', side, resultType: 'decision', reason: 'hantei' }),
    () => ({ type: 'completeMatch' }),
  ])();
}

describe('random command sequences', () => {
  const RUNS = 300;
  const STEPS = 80;

  it(`keep every invariant over ${RUNS} runs of ${STEPS} commands`, () => {
    const reached = { completed: 0, encho: 0, enchoWin: 0, hansokuPoint: 0, derivedUndone: 0 };
    for (let seed = 1; seed <= RUNS; seed++) {
      const rand = rng(seed);
      const h = new MatchHarness({
        matchTimeMs: 60_000,
        enchoTimeMs: rand() < 0.5 ? null : 30_000,
      });
      const ctx = () => `seed ${seed}, events ${JSON.stringify(h.events.map((e) => e.type))}`;

      for (let step = 0; step < STEPS; step++) {
        h.advance(Math.floor(rand() * 20_000));
        const wasCompleted = h.state.completed;
        const before = h.events.length;
        const result = h.run(randomCommand(rand));

        if (wasCompleted) expect(result.ok, ctx()).toBe(false);
        if (!result.ok) expect(h.events.length, ctx()).toBe(before);

        const bout = h.state.bouts[0]!;
        const red = scoreOf(bout, 'red');
        const white = scoreOf(bout, 'white');
        // Scoring stops at a decisive outcome, so no side can exceed pointsToWin.
        expect(Math.max(red, white), ctx()).toBeLessThanOrEqual(h.state.rules.pointsToWin);
        // In encho, at most one encho point is ever recorded.
        expect(bout.points.filter((p) => p.phase === 'encho').length, ctx()).toBeLessThanOrEqual(1);
        // Timers never show negative time.
        expect(timerValueMs(bout.timer, h.now), ctx()).toBeGreaterThanOrEqual(0);
        // Hansoku points always match the hansoku counts.
        const hansokuPoints = (s: 'red' | 'white') =>
          bout.points.filter((p) => p.kind === 'hansoku' && p.side === s).length;
        expect(hansokuPoints('white'), ctx()).toBe(
          Math.floor(bout.hansoku.red / h.state.rules.hansokuPerPoint),
        );
        expect(hansokuPoints('red'), ctx()).toBe(
          Math.floor(bout.hansoku.white / h.state.rules.hansokuPerPoint),
        );
        // A completed match always has a decisive or time outcome recorded.
        if (h.state.completed) expect(h.state.finalOutcome, ctx()).not.toBeNull();
        if (!h.state.completed && isDecisive(boutOutcome(bout, h.state.rules))) {
          expect(bout.timer.running, ctx()).toBe(false);
        }
        // Seqs are gapless.
        expect(
          h.events.map((e) => e.seq),
          ctx(),
        ).toEqual(h.events.map((_, i) => i + 1));
      }

      // Replay is deterministic and survives a JSON round trip through the schema (as from SQLite).
      const replayed = projectMatch(
        h.events.map((e) => parseMatchEvent(JSON.parse(JSON.stringify(e)))),
      );
      expect(replayed, `seed ${seed}`).toEqual(h.state);

      const bout = h.state.bouts[0]!;
      if (h.state.completed) reached.completed++;
      if (bout.phase === 'encho') reached.encho++;
      if (h.state.finalOutcome?.resultType === 'encho') reached.enchoWin++;
      if (h.events.some((e) => e.type === 'hansoku_point')) reached.hansokuPoint++;
      const undoneTargets = new Set(
        h.events.flatMap((e) => (e.type === 'event_undone' ? [e.payload.targetSeq] : [])),
      );
      if (h.events.some((e) => e.causedBySeq !== null && undoneTargets.has(e.causedBySeq))) {
        reached.derivedUndone++;
      }
    }
    // Guard against a generator that never reaches the interesting paths.
    for (const [path, count] of Object.entries(reached)) {
      expect(count, `runs reaching ${path}`).toBeGreaterThan(5);
    }
  });
});
