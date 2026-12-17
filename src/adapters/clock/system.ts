import type { Clock } from '../../core/ports.ts';

/** The machine's own clock and timers. */
export function createSystemClock(): Clock {
  /* Where a timer can be told not to keep the program alive, as in Node, it is: a deadline the
     library sets is not a reason for a process to stay up. A browser has no such thing. */
  return { now: () => Date.now(), after(ms, f) { const t = setTimeout(f, ms) as unknown as { unref?(): void }; if (typeof t == 'object' && t.unref) t.unref(); } };
}
