// What the dev site's pages share: one wallet made from what the dev dapp stored, handed to every
// wc44 element on the page, and a switch between the two themes. A session made on any page is
// the session on all of them, because they share the store.
import { createWallet } from '/wc44.js';
import '/widgets.js';

const query = new URLSearchParams(location.search);
export const wallet = createWallet({
  projectId: localStorage.getItem('wc44-pid') || query.get('projectId') || '', relayUrl: query.get('relay') || undefined,
  /* The chain picked on the dapp page first, as the default, then the others these pages can switch to. */
  chains: [...new Set([Number(localStorage.getItem('wc44-chain') || 11155111), 11155111, 1, 8453])],
  metadata: { name: 'wc44 dev site', description: 'The wc44 widgets, one page each', url: location.origin, icons: [] },
  store: { get: () => localStorage.getItem('wc44'), set: v => localStorage.setItem('wc44', v) },
});
for (const e of document.querySelectorAll('wc44-connect,wc44-account,wc44-log')) e.wallet = wallet;

/* A theme is a stylesheet: switching one is changing a link's address, and no markup. */
const link = document.querySelector('link[data-theme]'), pick = document.querySelector('[data-pick-theme]');
if (link && pick) {
  pick.value = localStorage.getItem('wc44-theme') || 'dev';
  const apply = () => { link.href = '/themes/' + pick.value + '.css'; localStorage.setItem('wc44-theme', pick.value); document.documentElement.dataset.theme = pick.value; };
  pick.onchange = apply; apply();
}
