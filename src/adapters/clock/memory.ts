import type { Clock } from '../../core/ports.ts';

/** A clock that moves only when told to: `advance` runs whatever fell due, in order. The test
    backend. */
export function createMemoryClock(start = 0): Clock & { advance(ms: number): void } {
  let t = start;
  const due: { at: number; f: () => void }[] = [];
  return {
    now: () => t,
    after(ms, f) { due.push({ at: t + ms, f }); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        due.sort((a, b) => a.at - b.at);
        const next = due[0]; if (!next || next.at > end) break;
        due.shift(); t = next.at; next.f();
      }
      t = end;
    },
  };
}
