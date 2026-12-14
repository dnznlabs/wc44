import type { Store } from '../../core/ports.ts';

/** The record under one `localStorage` key, so a reload under the wallet app finds its session. */
export function createLocalStore(key = 'wc44'): Store {
  return { get: () => localStorage.getItem(key), set: value => localStorage.setItem(key, value) };
}
