// The front: which way a wallet is reached, and what is remembered about it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSystemClock } from '../src/adapters/clock/system.ts';
import { createWebCrypto, createWebRandom } from '../src/adapters/crypto/webcrypto.ts';
import { createMemoryRelay } from '../src/adapters/socket/memory.ts';
import { createMemoryStore } from '../src/adapters/store/memory.ts';
import { createBrowserWallets, type WalletWindow } from '../src/adapters/wallets/eip6963.ts';
import { createMemoryWallets } from '../src/adapters/wallets/memory.ts';
import type { BrowserWallet, Provider } from '../src/core/ports.ts';
import { composeWallet } from '../src/core/wallet.ts';

const CRYPTO = { crypto: createWebCrypto(), random: createWebRandom() };
const ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const OPTS = { projectId: 'test', chains: [11155111], metadata: { name: 'unit' } };

function provider(accounts: string[] = [ADDR]) {
  const calls: string[] = [], handlers: { [event: string]: (v: unknown) => void } = {};
  const p: Provider = {
    request: async ({ method }) => { calls.push(method); return method === 'eth_chainId' ? '0xaa36a7' : method === 'personal_sign' ? '0xfeed' : accounts; },
    on(event, f) { handlers[event] = f; },
  };
  return { p, calls, fire: (event: string, v: unknown) => handlers[event]!(v) };
}
const ICON = 'data:image/svg+xml,<svg/>';
const ext = (p: Provider, id = 'example.fake', icon: string | null = ICON): BrowserWallet => ({ id, name: 'Fake Extension', icon, provider: p });

function setup(found: BrowserWallet[] = []) {
  const relay = createMemoryRelay(), store = createMemoryStore(), wallets = createMemoryWallets(found);
  const ports = { store, transport: relay.transport, clock: createSystemClock(), wallets, ...CRYPTO };
  return { relay, store, wallets, ports, wallet: composeWallet(OPTS, ports) };
}

test('connect with a wallet\'s id asks that wallet and never opens the relay', async () => {
  const { p, calls } = provider();
  const { wallet, relay } = setup([ext(p)]);

  const { uri, approval } = await wallet.connect('example.fake');
  const session = await approval;

  assert.equal(uri, undefined);
  assert.deepEqual(calls, ['eth_requestAccounts', 'eth_chainId']);
  assert.deepEqual(session, { accounts: [ADDR], chains: [11155111], chain: 11155111, wallet: { name: 'Fake Extension', icons: [ICON] } });
  assert.equal(wallet.via(), 'example.fake');
  assert.deepEqual(relay.urls, []);
});

test('a browser wallet\'s icon that is neither https nor an image in the link is listed and kept as none', async () => {
  const { p } = provider();
  const { wallet } = setup([ext(p, 'a.bad', 'javascript:alert(1)'), ext(p, 'b.html', 'data:text/html,<script>alert(1)</script>'), ext(p, 'c.http', 'http://wallet.example/i.png'), ext(p, 'd.good', 'https://wallet.example/i.png')]);

  const listed = wallet.wallets().map(w => w.icon);
  const session = await (await wallet.connect('a.bad')).approval;

  assert.deepEqual(listed, [null, null, null, 'https://wallet.example/i.png']);
  assert.deepEqual(session.wallet.icons, []);
});

test('connect with no id starts a relay pairing and leaves the browser wallet alone', async () => {
  const { p, calls } = provider();
  const { wallet, relay } = setup([ext(p)]);

  const { uri } = await wallet.connect();

  assert.match(uri!, /^wc:[0-9a-f]{64}@2\?/);
  assert.equal(relay.urls.length, 1);
  assert.deepEqual(calls, []);
  assert.equal(wallet.via(), null);
});

test('connect with an id nothing announced is an error', async () => {
  const { wallet } = setup();

  await assert.rejects(wallet.connect('nobody.here'), /not in this browser/);
});

test('a browser wallet that gives no account rejects the approval and is not remembered', async () => {
  const { wallet, store } = setup([ext(provider([]).p)]);

  const { approval } = await wallet.connect('example.fake');

  await assert.rejects(approval, /gave no account/);
  assert.equal(wallet.via(), null); assert.equal(store.get(), null);
});

test('a request goes to the browser wallet that is connected', async () => {
  const { p, calls } = provider();
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;

  const signed = await wallet.request({ method: 'personal_sign', params: ['0x00', ADDR] });

  assert.equal(signed, '0xfeed');
  assert.equal(calls.at(-1), 'personal_sign');
});

test('a request with nothing connected is refused', async () => {
  const { wallet } = setup();

  await assert.rejects(wallet.request({ method: 'personal_sign' }), /no wallet connected/);
});

test('after a reload the remembered browser wallet is resumed without a prompt', async () => {
  const { p, calls } = provider();
  const first = setup([ext(p)]);
  await (await first.wallet.connect('example.fake')).approval;
  calls.length = 0;

  const again = composeWallet(OPTS, first.ports);
  const session = await again.resume();

  assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
  assert.deepEqual(session!.accounts, [ADDR]);
  assert.equal(again.via(), 'example.fake');
});

test('two resumes at once ask the remembered browser wallet once, and both get the session', async () => {
  const { p, calls } = provider();
  const first = setup([ext(p)]);
  await (await first.wallet.connect('example.fake')).approval;
  calls.length = 0;
  const again = composeWallet(OPTS, first.ports);

  const [one, two] = await Promise.all([again.resume(), again.resume()]);

  assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
  assert.deepEqual(one!.accounts, [ADDR]); assert.deepEqual(two!.accounts, [ADDR]);
});

test('resume waits for a remembered wallet that announces itself a moment late', async () => {
  const { p } = provider();
  const store = createMemoryStore(JSON.stringify({ via: 'example.fake', wc: null })), wallets = createMemoryWallets();
  const wallet = composeWallet(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), wallets, ...CRYPTO });

  setTimeout(() => wallets.announce(ext(p)), 120);
  const session = await wallet.resume();

  assert.deepEqual(session!.accounts, [ADDR]);
});

test('resume gives up on a remembered wallet that never turns up', async () => {
  const store = createMemoryStore(JSON.stringify({ via: 'gone.wallet', wc: null }));
  const wallet = composeWallet(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), wallets: createMemoryWallets(), ...CRYPTO });

  assert.equal(await wallet.resume(), null);
});

test('the browser wallet\'s own events move the session, and losing every account ends it', async () => {
  const { p, fire } = provider();
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  const seen: unknown[] = [];
  wallet.on('chain', c => seen.push(c)); wallet.on('accounts', a => seen.push(a)); wallet.on('disconnect', () => seen.push('gone'));

  fire('chainChanged', '0x1'); fire('accountsChanged', ['0xabc']); fire('accountsChanged', []);

  assert.deepEqual(seen, [1, ['0xabc'], 'gone']);
  assert.equal(wallet.session(), null);
});

test('disconnect forgets which wallet was used', async () => {
  const { wallet, store } = setup([ext(provider().p)]);
  await (await wallet.connect('example.fake')).approval;

  await wallet.disconnect();

  assert.equal(wallet.via(), null); assert.equal(wallet.session(), null);
  assert.equal(JSON.parse(store.get()!).via, null);
});

test('a wallet announced later is listed and the page is told', async () => {
  const { wallet, wallets } = setup();
  const told: unknown[] = []; wallet.on('wallets', w => told.push(w));

  wallets.announce(ext(provider().p));

  assert.deepEqual(wallet.wallets(), [{ id: 'example.fake', name: 'Fake Extension', icon: ICON }]);
  assert.deepEqual(told, [wallet.wallets()]);
});

/* The discovery adapter, over an EventTarget standing in for the window. */
function fakeWindow(announced: { rdns: string; name: string; icon?: string }[], legacy?: Provider): WalletWindow {
  const win: WalletWindow = Object.assign(new EventTarget(), legacy ? { ethereum: legacy } : {});
  win.addEventListener('eip6963:requestProvider', () => announced.forEach(info => win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info, provider: provider().p } }))));
  return win;
}

test('discovery asks once and lists each announced wallet once, by its rdns', () => {
  const win = fakeWindow([{ rdns: 'a.one', name: 'One', icon: 'data:,1' }, { rdns: 'b.two', name: 'Two' }, { rdns: 'a.one', name: 'One again' }]);

  const found = createBrowserWallets(win).list();

  assert.deepEqual(found.map(({ id, name, icon }) => ({ id, name, icon })), [{ id: 'a.one', name: 'One', icon: 'data:,1' }, { id: 'b.two', name: 'Two', icon: null }]);
});

test('the old global is listed only when nothing announced itself', () => {
  const legacy = provider().p;

  const alone = createBrowserWallets(fakeWindow([], legacy)).list(), beside = createBrowserWallets(fakeWindow([{ rdns: 'a.one', name: 'One' }], legacy)).list();

  assert.deepEqual(alone, [{ id: 'injected', name: 'Browser wallet', icon: null, provider: legacy }]);
  assert.deepEqual(beside.map(w => w.id), ['a.one']);
});

test('a wallet that announces itself after the first ask is passed on to whoever watches', () => {
  const win = fakeWindow([]), source = createBrowserWallets(win);
  let changed = 0; source.watch(() => changed++);

  win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { rdns: 'late.one', name: 'Late' }, provider: provider().p } }));

  assert.equal(changed, 1);
  assert.deepEqual(source.list().map(w => w.id), ['late.one']);
});

test('with no window there are no wallets', () => {
  assert.deepEqual(createBrowserWallets(null).list(), []);
});

test('with no curve cryptography the relay is reported unavailable before any connect, and a browser wallet still connects', async () => {
  const { p } = provider();
  const relay = createMemoryRelay();
  const wallet = composeWallet(OPTS, { store: createMemoryStore(), transport: relay.transport, clock: createSystemClock(), wallets: createMemoryWallets([ext(p)]), ...CRYPTO, crypto: { ...CRYPTO.crypto, available: async () => false } });

  const can = await wallet.capabilities();
  const { approval } = await wallet.connect('example.fake');
  const session = await approval;

  assert.deepEqual(can, { relay: false });
  assert.deepEqual(session.accounts, [ADDR]);
  await assert.rejects(wallet.connect(), /cannot reach a wallet by relay/);
  assert.deepEqual(relay.urls, []);
});

test('WebCrypto with both curves reports the relay available', async () => {
  const { wallet } = setup();

  assert.deepEqual(await wallet.capabilities(), { relay: true });
});

test('WebCrypto whose key generation refuses a curve reports the relay unavailable', async t => {
  const real = crypto.subtle.generateKey;
  t.after(() => { crypto.subtle.generateKey = real; });
  crypto.subtle.generateKey = ((a: { name: string }, ...rest: unknown[]) => (a.name === 'Ed25519' ? Promise.reject(new Error('NotSupportedError')) : (real as (...x: unknown[]) => unknown).call(crypto.subtle, a, ...rest))) as typeof real;

  const can = await createWebCrypto().available();

  assert.equal(can, false);
});

test('disconnect withdraws the site\'s permission from a wallet in the browser, once', async () => {
  const { p, calls, fire } = provider();
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  let gone = 0; wallet.on('disconnect', () => gone++);

  await wallet.disconnect();
  fire('accountsChanged', []);

  assert.equal(calls.at(-1), 'wallet_revokePermissions');
  assert.equal(wallet.session(), null); assert.equal(gone, 1);
});

test('a wallet in the browser that cannot withdraw a permission is still forgotten', async () => {
  const { p } = provider();
  const refusing: Provider = { ...p, request: a => (a.method === 'wallet_revokePermissions' ? Promise.reject(Object.assign(new Error('unsupported'), { code: -32601 })) : p.request(a)) };
  const { wallet } = setup([ext(refusing)]);
  await (await wallet.connect('example.fake')).approval;
  let gone = 0; wallet.on('disconnect', () => gone++);

  await wallet.disconnect();

  assert.equal(wallet.session(), null); assert.equal(wallet.via(), null); assert.equal(gone, 1);
});

test('a wallet in the browser that never answers the withdrawal does not hold up the disconnect', async () => {
  const { p } = provider();
  const silent: Provider = { ...p, request: a => (a.method === 'wallet_revokePermissions' ? new Promise(() => {}) : p.request(a)) };
  const { wallet } = setup([ext(silent)]);
  await (await wallet.connect('example.fake')).approval;
  let gone = 0; wallet.on('disconnect', () => gone++);

  await wallet.disconnect();

  assert.equal(wallet.session(), null); assert.equal(wallet.via(), null); assert.equal(gone, 1);
});
