import { DEFAULT_RULES, type RulesConfig } from '../domain/rules.js';
import type { MatchEvent } from '../events/events.js';
import { decide, type DecideResult, type MatchCommand } from './decide.js';
import { projectMatch } from './project.js';
import { activeBout } from './selectors.js';
import type { BoutState, MatchState } from './state.js';

/**
 * Test helper that behaves like the server: decide → append → re-project.
 * Time is a fake clock advanced explicitly.
 */
export class MatchHarness {
  events: MatchEvent[] = [];
  state: MatchState = projectMatch([]);
  now = 1_000_000;

  constructor(rules: Partial<RulesConfig> = {}, load = true) {
    if (load) this.ok({ type: 'load', rules: { ...DEFAULT_RULES, ...rules }, courtId: 1 });
  }

  /** Run a command; returns the decide result without throwing. */
  run(cmd: MatchCommand): DecideResult {
    const result = decide(this.state, cmd, this.now);
    if (result.ok) {
      this.events.push(...result.events);
      this.state = projectMatch(this.events);
    }
    return result;
  }

  /** Run a command that must succeed. */
  ok(cmd: MatchCommand): MatchEvent[] {
    const result = this.run(cmd);
    if (!result.ok)
      throw new Error(`${cmd.type} failed: ${result.error.code} ${result.error.message}`);
    return result.events;
  }

  /** Run a command that must fail; returns the error code. */
  err(cmd: MatchCommand): string {
    const result = this.run(cmd);
    if (result.ok) throw new Error(`${cmd.type} unexpectedly succeeded`);
    return result.error.code;
  }

  advance(ms: number): this {
    this.now += ms;
    return this;
  }

  get bout(): BoutState {
    const b = activeBout(this.state);
    if (!b) throw new Error('no active bout');
    return b;
  }
}
