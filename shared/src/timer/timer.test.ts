import { describe, expect, it } from 'vitest';
import {
  adjustTimer,
  countdownTimer,
  countupTimer,
  isTimerAtZero,
  msUntilExpiry,
  setTimerValue,
  startTimer,
  stopTimer,
  timerValueMs,
} from './timer.js';
import { bestOffset, clockSample, toServerTime } from './clock.js';

const T0 = 1_700_000_000_000;

describe('countdown timer', () => {
  it('holds its value while stopped', () => {
    const t = countdownTimer(300_000);
    expect(timerValueMs(t, T0)).toBe(300_000);
    expect(timerValueMs(t, T0 + 99_999)).toBe(300_000);
  });

  it('counts down from startedAt while running', () => {
    const t = startTimer(countdownTimer(300_000), T0);
    expect(timerValueMs(t, T0)).toBe(300_000);
    expect(timerValueMs(t, T0 + 1_500)).toBe(298_500);
  });

  it('never goes below zero', () => {
    const t = startTimer(countdownTimer(5_000), T0);
    expect(timerValueMs(t, T0 + 60_000)).toBe(0);
    expect(isTimerAtZero(t, T0 + 5_000)).toBe(true);
    expect(isTimerAtZero(t, T0 + 4_999)).toBe(false);
  });

  it('treats a clock reading before startedAt as zero elapsed', () => {
    const t = startTimer(countdownTimer(10_000), T0);
    expect(timerValueMs(t, T0 - 500)).toBe(10_000);
  });

  it('stop captures remaining time; resume continues from it', () => {
    let t = startTimer(countdownTimer(300_000), T0);
    t = stopTimer(t, T0 + 10_000);
    expect(t).toMatchObject({ running: false, startedAt: null, baseMs: 290_000 });
    expect(timerValueMs(t, T0 + 50_000)).toBe(290_000);
    t = startTimer(t, T0 + 50_000);
    expect(timerValueMs(t, T0 + 55_000)).toBe(285_000);
  });

  it('start and stop are idempotent', () => {
    const running = startTimer(countdownTimer(1_000), T0);
    expect(startTimer(running, T0 + 500)).toBe(running);
    const stopped = countdownTimer(1_000);
    expect(stopTimer(stopped, T0)).toBe(stopped);
  });

  it('refuses to start at zero', () => {
    const t = countdownTimer(0);
    expect(startTimer(t, T0)).toBe(t);
  });

  it('adjusts while stopped and clamps at zero', () => {
    const t = countdownTimer(10_000);
    expect(adjustTimer(t, T0, 5_000).baseMs).toBe(15_000);
    expect(adjustTimer(t, T0, -30_000).baseMs).toBe(0);
  });

  it('adjusts while running by rebasing on the adjustment time', () => {
    let t = startTimer(countdownTimer(60_000), T0);
    t = adjustTimer(t, T0 + 10_000, 5_000);
    expect(t.running).toBe(true);
    expect(timerValueMs(t, T0 + 10_000)).toBe(55_000);
    expect(timerValueMs(t, T0 + 20_000)).toBe(45_000);
  });

  it('stops a running timer that is set to zero', () => {
    const t = setTimerValue(startTimer(countdownTimer(60_000), T0), T0 + 1_000, 0);
    expect(t).toMatchObject({ running: false, baseMs: 0 });
  });

  it('reports time until expiry only for running countdowns', () => {
    expect(msUntilExpiry(countdownTimer(5_000), T0)).toBeNull();
    expect(msUntilExpiry(startTimer(countdownTimer(5_000), T0), T0 + 2_000)).toBe(3_000);
    expect(msUntilExpiry(startTimer(countupTimer(), T0), T0 + 2_000)).toBeNull();
  });
});

describe('count-up timer (unlimited encho)', () => {
  it('counts elapsed time and never reaches zero', () => {
    let t = startTimer(countupTimer(), T0);
    expect(timerValueMs(t, T0 + 42_000)).toBe(42_000);
    expect(isTimerAtZero(t, T0 + 42_000)).toBe(false);
    t = stopTimer(t, T0 + 42_000);
    t = startTimer(t, T0 + 100_000);
    expect(timerValueMs(t, T0 + 101_000)).toBe(43_000);
  });
});

describe('clock offset', () => {
  it('estimates offset from the request midpoint', () => {
    // Client clock is 5 s behind the server; 100 ms round trip.
    const s = clockSample(T0, T0 + 5_000 + 50, T0 + 100);
    expect(s).toEqual({ offsetMs: 5_000, rttMs: 100 });
    expect(toServerTime(T0 + 1_000, s.offsetMs)).toBe(T0 + 6_000);
  });

  it('prefers the lowest-latency sample', () => {
    expect(
      bestOffset([
        { offsetMs: 900, rttMs: 400 },
        { offsetMs: 1_002, rttMs: 12 },
        { offsetMs: 1_100, rttMs: 80 },
      ]),
    ).toBe(1_002);
  });

  it('defaults to zero offset with no samples', () => {
    expect(bestOffset([])).toBe(0);
  });
});
