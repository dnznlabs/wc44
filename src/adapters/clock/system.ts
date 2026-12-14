import type { Clock } from '../../core/ports.ts';

/** The machine's own clock and timers. */
export function createSystemClock(): Clock {
  return { now: () => Date.now(), after(ms, f) { setTimeout(f, ms); } };
}
