import type { BrowserWallet, WalletSource } from '../../core/ports.ts';

/** A fixed set of wallets, with `announce` for one that turns up late. The test backend, and what
    a page outside a browser gets. */
export function createMemoryWallets(initial: BrowserWallet[] = []): WalletSource & { announce(w: BrowserWallet): void } {
  const found = [...initial], watchers: (() => void)[] = [];
  return {
    list: () => [...found],
    watch(changed) { watchers.push(changed); },
    announce(w) { found.push(w); watchers.forEach(f => f()); },
  };
}
