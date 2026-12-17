// What a page that uses the widgets writes, typechecked against the installed tarball with a page's
// globals and no Node types: the elements by tag name, their `wallet`, the log's `write`, and the
// one event.
import { createWallet } from '@dnzn/wc44';
import type { Wc44Account, Wc44Connect, Wc44Log } from '@dnzn/wc44/widgets';
import '@dnzn/wc44/widgets';

const wallet = createWallet({ projectId: 'x', chains: [1], metadata: { name: 'consumer' } });
export const connect: Wc44Connect = document.createElement('wc44-connect');
export const account: Wc44Account = document.createElement('wc44-account');
export const log: Wc44Log = document.createElement('wc44-log');
connect.wallet = wallet; account.wallet = wallet; log.wallet = wallet;
log.write('a line of the page\'s own', 1);
connect.addEventListener('wc44-error', e => log.write(e.detail));
