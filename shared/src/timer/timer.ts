/**
 * Server-authoritative timer. The timer is a value, never a ticking interval:
 * when running, its current value is derived from `startedAt` (server epoch ms)
 * and `baseMs` (the value at the moment it started).
 *
 * - mode 'down': baseMs is remaining time; the value never goes below 0.
 * - mode 'up':   baseMs is elapsed time (used for unlimited encho).
 */
export type TimerMode = 'down' | 'up';

export interface TimerState {
  mode: TimerMode;
  running: boolean;
  startedAt: number | null;
  baseMs: number;
}

export const countdownTimer = (ms: number): TimerState => ({
  mode: 'down',
  running: false,
  startedAt: null,
  baseMs: Math.max(0, ms),
});

export const countupTimer = (): TimerState => ({
  mode: 'up',
  running: false,
  startedAt: null,
  baseMs: 0,
});

/** Current timer value at server time `now`. */
export function timerValueMs(timer: TimerState, now: number): number {
  if (!timer.running || timer.startedAt === null) return timer.baseMs;
  const elapsed = Math.max(0, now - timer.startedAt);
  return timer.mode === 'down' ? Math.max(0, timer.baseMs - elapsed) : timer.baseMs + elapsed;
}

export const isTimerAtZero = (timer: TimerState, now: number): boolean =>
  timer.mode === 'down' && timerValueMs(timer, now) === 0;

export function startTimer(timer: TimerState, at: number): TimerState {
  if (timer.running) return timer;
  if (timer.mode === 'down' && timer.baseMs <= 0) return timer;
  return { ...timer, running: true, startedAt: at };
}

export function stopTimer(timer: TimerState, at: number): TimerState {
  if (!timer.running) return timer;
  return { ...timer, running: false, startedAt: null, baseMs: timerValueMs(timer, at) };
}

/** Set the timer to an absolute value. A running timer keeps running from the new value. */
export function setTimerValue(timer: TimerState, at: number, ms: number): TimerState {
  const value = Math.max(0, ms);
  if (!timer.running) return { ...timer, baseMs: value };
  if (timer.mode === 'down' && value === 0) {
    return { ...timer, running: false, startedAt: null, baseMs: 0 };
  }
  return { ...timer, baseMs: value, startedAt: at };
}

export const adjustTimer = (timer: TimerState, at: number, deltaMs: number): TimerState =>
  setTimerValue(timer, at, timerValueMs(timer, at) + deltaMs);

/** Milliseconds until a running countdown reaches zero, or null if it never will. */
export function msUntilExpiry(timer: TimerState, now: number): number | null {
  if (!timer.running || timer.mode !== 'down') return null;
  return timerValueMs(timer, now);
}
