import type { BrowserWallet, Provider, WalletSource } from '../../core/ports.ts';

/** The part of `window` discovery uses, so a test can hand in an `EventTarget` of its own. */
export interface WalletWindow extends EventTarget { ethereum?: Provider }

interface Announcement { info?: { rdns: string; name: string; icon?: string }; provider?: Provider }

/** EIP-6963: each wallet in the browser announces itself when asked, so two extensions do not
    fight over one global. The old global is listed, as `injected`, only when nothing announced. */
export function createBrowserWallets(win: WalletWindow | null = (globalThis as { window?: WalletWindow }).window || null): WalletSource {
  const found = new Map<string, BrowserWallet>(), watchers: (() => void)[] = [];
  if (win) {
    win.addEventListener('eip6963:announceProvider', e => {
      const d: Announcement = (e as CustomEvent).detail || {};
      /* An announcement is any script's to make, so its fields are taken as text and nothing else,
         and only the first twenty wallets are listed. */
      if (d.info && d.provider && typeof d.info.rdns === 'string' && !found.has(d.info.rdns) && found.size < 20) { found.set(d.info.rdns, { id: d.info.rdns, name: String(d.info.name), icon: typeof d.info.icon === 'string' ? d.info.icon : null, provider: d.provider }); watchers.forEach(f => f()); }
    });
    /* A wallet answers during the dispatch itself, so the listener above is in place first. */
    win.dispatchEvent(new Event('eip6963:requestProvider'));
  }
  return {
    list: () => (found.size || !win || !win.ethereum ? [...found.values()] : [{ id: 'injected', name: 'Browser wallet', icon: null, provider: win.ethereum }]),
    watch(changed) { watchers.push(changed); },
  };
}
