import type { Store } from '../../core/ports.ts';

/** A record that lasts as long as the page does. The default, and the test backend. */
export function createMemoryStore(initial: string | null = null): Store {
  let v = initial;
  return { get: () => v, set: value => { v = value; } };
}
