// The front: which way a wallet is reached, and what is remembered about it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMemoryClock } from '../src/adapters/clock/memory.ts';
import { createSystemClock } from '../src/adapters/clock/system.ts';
import { createWebCrypto, createWebRandom } from '../src/adapters/crypto/webcrypto.ts';
import { createMemoryRelay } from '../src/adapters/socket/memory.ts';
import { createMemoryStore } from '../src/adapters/store/memory.ts';
import { createBrowserWallets, type WalletWindow } from '../src/adapters/wallets/eip6963.ts';
import { createMemoryWallets } from '../src/adapters/wallets/memory.ts';
import type { BrowserWallet, Provider } from '../src/core/ports.ts';
import { composeWallet } from '../src/core/wallet.ts';
import { handWallet } from './hand-wallet.ts';

const CRYPTO = { crypto: createWebCrypto(), random: createWebRandom() };
const ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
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

test('a provider replaced under the same id is asked at the next connect, and the old one is no longer heard', async () => {
  const old = provider(), next = provider([OTHER]);
  let found = ext(old.p, 'injected');
  const wallet = composeWallet(OPTS, { ...setup().ports, wallets: { list: () => [found], watch() {} } });
  await (await wallet.connect('injected')).approval;
  const heard: string[][] = []; wallet.on('accounts', a => heard.push(a));

  found = ext(next.p, 'injected');
  const session = await (await wallet.connect('injected')).approval;
  old.fire('accountsChanged', [ADDR]);

  assert.deepEqual(session.accounts, [OTHER]);
  assert.ok(next.calls.includes('eth_requestAccounts'));
  assert.deepEqual(heard, []);
  assert.deepEqual(wallet.session()!.accounts, [OTHER]);
});

test('a refused connect to a replaced provider leaves the old one heard', async () => {
  const old = provider(), next = provider();
  next.p.request = async () => { throw new Error('refused'); };
  let found = ext(old.p, 'injected');
  const wallet = composeWallet(OPTS, { ...setup().ports, wallets: { list: () => [found], watch() {} } });
  await (await wallet.connect('injected')).approval;
  const heard: string[][] = []; wallet.on('accounts', a => heard.push(a));

  found = ext(next.p, 'injected');
  await assert.rejects((await wallet.connect('injected')).approval);
  old.fire('accountsChanged', [OTHER]);

  assert.deepEqual(heard, [[OTHER]]);
  assert.deepEqual(wallet.session()!.accounts, [OTHER]);
});

test('a browser wallet\'s icon that is not an image in the link, https included, is listed and kept as none', async () => {
  const { p } = provider();
  const { wallet } = setup([ext(p, 'a.bad', 'javascript:alert(1)'), ext(p, 'b.html', 'data:text/html,<script>alert(1)</script>'), ext(p, 'c.http', 'http://wallet.example/i.png'), ext(p, 'd.good', 'https://wallet.example/i.png')]);

  const listed = wallet.wallets().map(w => w.icon);
  const session = await (await wallet.connect('a.bad')).approval;

  assert.deepEqual(listed, [null, null, null, null]);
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

  fire('chainChanged', '0x1'); fire('accountsChanged', [OTHER]); fire('accountsChanged', []);

  assert.deepEqual(seen, [1, [OTHER], 'gone']);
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

/** A browser wallet on `chain` that does as it is asked: `obeys` false refuses a switch. */
function roaming(chain: number, obeys = true) {
  const asked: { method: string; params?: unknown }[] = [], handlers: { [event: string]: (v: unknown) => void } = {};
  const p: Provider = {
    request: async ({ method, params }) => {
      asked.push({ method, params });
      if (method === 'eth_chainId') return '0x' + chain.toString(16);
      if (method === 'wallet_switchEthereumChain') { if (!obeys) throw Object.assign(new Error('User rejected.'), { code: 4001 }); chain = Number((params as [{ chainId: string }])[0].chainId); return null; }
      return method === 'personal_sign' ? '0xfeed' : [ADDR];
    },
    on(event, f) { handlers[event] = f; },
  };
  return { p, asked, switches: () => asked.filter(q => q.method === 'wallet_switchEthereumChain').map(q => (q.params as [{ chainId: string }])[0].chainId), fire: (event: string, v: unknown) => handlers[event]!(v) };
}
const two = (found: BrowserWallet[]) => { const s = setup(found); return composeWallet({ ...OPTS, chains: [11155111, 8453] }, s.ports); };

test('a browser wallet off the page\'s chains is asked to switch, and refused a request until it has', async () => {
  const { p, switches, fire } = roaming(1, false);
  const { wallet } = setup([ext(p)]);

  const session = await (await wallet.connect('example.fake')).approval;

  assert.equal(session.chain, 1);
  assert.deepEqual(switches(), ['0xaa36a7']);
  await assert.rejects(wallet.request({ method: 'personal_sign' }), /on chain 1, which this page did not ask for/);
  fire('chainChanged', '0xaa36a7');
  assert.equal(await wallet.request({ method: 'personal_sign' }), '0xfeed');
});

test('a browser wallet that leaves the page\'s chains is asked back', async () => {
  const { p, switches, fire } = roaming(11155111, false);
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;

  fire('chainChanged', '0x1'); fire('chainChanged', '0x1'); fire('chainChanged', 'mainnet');

  assert.deepEqual(switches(), ['0xaa36a7']);
  assert.equal(wallet.session()!.chain, 1);
});

test('a browser wallet resumed off the page\'s chains is not prompted, and is still refused a request', async () => {
  const there = roaming(11155111);
  const first = setup([ext(there.p)]);
  await (await first.wallet.connect('example.fake')).approval;
  const away = roaming(1, false);
  const again = composeWallet(OPTS, { ...first.ports, wallets: createMemoryWallets([ext(away.p)]) });

  const session = await again.resume();

  assert.equal(session!.chain, 1);
  assert.deepEqual(away.switches(), []);
  await assert.rejects(again.request({ method: 'personal_sign' }), /on chain 1, which this page did not ask for/);
});

test('switch asks a browser wallet for one of the page\'s chains and follows it there with no event', async () => {
  const { p, switches } = roaming(11155111);
  const wallet = two([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  const seen: number[] = [];
  wallet.on('chain', c => seen.push(c));

  await wallet.switch(8453);

  assert.deepEqual(switches(), ['0x2105']);
  assert.equal(wallet.session()!.chain, 8453);
  assert.deepEqual(seen, [8453]);
});

test('a move the wallet reports while switch asks where it is outranks the answer', async () => {
  const handlers: { [event: string]: (v: unknown) => void } = {};
  let at = '0xaa36a7', switched = false;
  const p: Provider = {
    request: async ({ method, params }) => {
      if (method === 'wallet_switchEthereumChain') { at = (params as [{ chainId: string }])[0].chainId; switched = true; return null; }
      if (method === 'eth_chainId' && switched) { const was = at; handlers['chainChanged']!('0xaa36a7'); return was; }
      return method === 'eth_chainId' ? at : [ADDR];
    },
    on(event, f) { handlers[event] = f; },
  };
  const wallet = two([ext(p)]);
  await (await wallet.connect('example.fake')).approval;

  await wallet.switch(8453);

  assert.equal(wallet.session()!.chain, 11155111);
});

test('switch refuses a chain the page did not ask for without asking the wallet, and passes a refusal on', async () => {
  const { p, switches } = roaming(11155111, false);
  const wallet = two([ext(p)]);
  await assert.rejects(wallet.switch(8453), /no wallet connected/);
  await (await wallet.connect('example.fake')).approval;

  await assert.rejects(wallet.switch(1), /did not ask for chain 1/);
  await assert.rejects(wallet.switch(8453), (e: Error & { code?: number }) => e.code === 4001);

  assert.deepEqual(switches(), ['0x2105']);
  assert.equal(wallet.session()!.chain, 11155111);
});

const tick = () => new Promise(r => setTimeout(r, 5));

test('a pairing left for a browser wallet is withdrawn, and settling it later changes nothing', async () => {
  const { p } = provider();
  const { wallet, relay } = setup([ext(p)]);
  const { uri } = await wallet.connect();
  const seen: string[] = [];
  for (const name of ['session', 'accounts', 'chain', 'status', 'error', 'disconnect'] as const) wallet.on(name, () => seen.push(name));

  await (await wallet.connect('example.fake')).approval;
  handWallet(relay, uri!, () => ({ result: '0xbad' }), { accounts: ['eip155:11155111:' + ADDR] });
  for (let i = 0; i < 20; i++) await tick();

  assert.equal(wallet.pairing(), null);
  assert.equal(wallet.via(), 'example.fake');
  assert.deepEqual(wallet.session()!.accounts, [ADDR]);
  assert.deepEqual(seen, ['session']);
  assert.equal(await wallet.request({ method: 'personal_sign' }), '0xfeed');
});

test('a relay session is ended when a browser wallet is connected in its place', async () => {
  const { p } = provider();
  const { wallet, relay } = setup([ext(p)]);
  const { uri, approval } = await wallet.connect();
  const w = handWallet(relay, uri!, () => ({ result: '0xbad' }), { accounts: ['eip155:11155111:' + ADDR] });
  await approval;

  await (await wallet.connect('example.fake')).approval;
  const seen: unknown[] = [];
  wallet.on('accounts', a => seen.push(a)); wallet.on('disconnect', () => seen.push('gone'));
  w.send({ id: 5, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'accountsChanged', data: ['eip155:11155111:' + OTHER] } } }, 1110);
  for (let i = 0; i < 20; i++) await tick();

  assert.deepEqual(seen, []);
  assert.equal(relay.published.filter(m => m.tag === 1112).length, 1);
  assert.equal(wallet.via(), 'example.fake');
  assert.deepEqual(wallet.session()!.accounts, [ADDR]);
  assert.equal(await wallet.request({ method: 'personal_sign' }), '0xfeed');
});

test('a second browser wallet takes over, and the first one\'s events are no longer heard', async () => {
  const a = roaming(11155111), b = roaming(11155111);
  const { wallet } = setup([ext(a.p, 'a.fake'), ext(b.p, 'b.fake')]);
  await (await wallet.connect('a.fake')).approval;
  await (await wallet.connect('b.fake')).approval;
  await (await wallet.connect('a.fake')).approval;
  await (await wallet.connect('b.fake')).approval;
  const seen: unknown[] = [];
  wallet.on('chain', c => seen.push(c)); wallet.on('accounts', c => seen.push(c)); wallet.on('disconnect', () => seen.push('gone'));

  a.fire('chainChanged', '0x1'); a.fire('accountsChanged', []);

  assert.deepEqual(seen, []);
  assert.deepEqual(a.switches(), []);
  assert.equal(wallet.via(), 'b.fake');
});

test('a request that names a chain the browser wallet is not on is refused, not sent', async () => {
  const { p, asked } = roaming(11155111);
  const wallet = two([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  asked.length = 0;

  await assert.rejects(wallet.request({ method: 'eth_sendTransaction', params: [{}], chain: 8453 }), /on chain 11155111, not 8453/);
  const same = await wallet.request({ method: 'personal_sign', chain: 11155111 });

  assert.equal(same, '0xfeed');
  assert.deepEqual(asked.map(q => q.method), ['personal_sign']);
});

test('only a switch or an added chain passes while a browser wallet is off the page\'s chains', async () => {
  const { p, asked } = roaming(1, false);
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  asked.length = 0;

  await assert.rejects(wallet.request({ method: 'wallet_sendCalls' }), /did not ask for/);
  await wallet.request({ method: 'wallet_addEthereumChain', params: [{}] });

  assert.deepEqual(asked.map(q => q.method), ['wallet_addEthereumChain']);
});

test('what a browser wallet calls an account is kept only if it is an address, and a chain only if it is a number', async () => {
  const answers: { [method: string]: unknown } = { eth_requestAccounts: [ADDR, 7, '0xabc', null], eth_chainId: '0xaa36a7' };
  const handlers: { [event: string]: (v: unknown) => void } = {};
  const p: Provider = { request: async ({ method }) => answers[method], on(event, f) { handlers[event] = f; } };
  const { wallet } = setup([ext(p)]);
  const first = [...(await (await wallet.connect('example.fake')).approval).accounts];
  const seen: unknown[] = [];
  wallet.on('accounts', a => seen.push(a)); wallet.on('disconnect', () => seen.push('gone'));

  handlers['accountsChanged']!([OTHER, {}]); handlers['accountsChanged']!(null); handlers['accountsChanged']!([{}]);
  const still = wallet.session();
  handlers['accountsChanged']!([]);

  assert.deepEqual(still && still.accounts, [OTHER]);

  assert.deepEqual(first, [ADDR]);
  assert.deepEqual(seen, [[OTHER], 'gone']);
  for (const [accounts, chain, why] of [['nobody', '0x1', /gave no account/], [[ADDR], 'mainnet', /gave no chain/], [[ADDR], '0x0', /gave no chain/]] as const) {
    const q: Provider = { request: async ({ method }) => (method === 'eth_chainId' ? chain : accounts) };
    const fresh = setup([ext(q)]);
    await assert.rejects((await fresh.wallet.connect('example.fake')).approval, why);
    assert.equal(fresh.wallet.via(), null);
  }
});

test('an announcement\'s fields are taken as text, and one with no rdns is not listed', () => {
  const win = new EventTarget() as WalletWindow, p: Provider = { request: async () => null };
  const wallets = createBrowserWallets(win);

  for (const info of [{ rdns: 'a.fake', name: { toString: () => 'Odd' }, icon: 7 }, { rdns: 9, name: 'No id' }]) win.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail: { info, provider: p } }));

  assert.deepEqual(wallets.list().map(({ id, name, icon }) => ({ id, name, icon })), [{ id: 'a.fake', name: 'Odd', icon: null }]);
});

/** A provider whose answer to `method` waits until `release` is called, or for ever. */
function holding(method: string) {
  const { p } = provider();
  let release: () => void = () => {};
  const asked: string[] = [];
  const held: Provider = { ...p, request: a => { asked.push(a.method); return a.method === method ? new Promise(r => { release = () => r(p.request(a)); }) : p.request(a); } };
  return { p: held, calls: asked, release: () => release() };
}

test('a browser wallet approved after another was connected answers nothing', async () => {
  const slow = holding('eth_requestAccounts'), b = roaming(11155111);
  const { wallet } = setup([ext(slow.p, 'a.fake'), ext(b.p, 'b.fake')]);
  const first = (await wallet.connect('a.fake')).approval;
  await (await wallet.connect('b.fake')).approval;

  slow.release();

  await assert.rejects(first, /another wallet was connected/);
  assert.equal(wallet.via(), 'b.fake');
  assert.equal(await wallet.request({ method: 'personal_sign' }), '0xfeed');
  assert.deepEqual(slow.calls.filter(m => m === 'personal_sign'), []);
});

test('a browser wallet approved after a disconnect or a relay pairing answers nothing', async () => {
  for (const after of ['disconnect', 'pairing'] as const) {
    const slow = holding('eth_requestAccounts');
    const { wallet } = setup([ext(slow.p)]);
    const first = (await wallet.connect('example.fake')).approval;
    if (after === 'disconnect') await wallet.disconnect(); else await wallet.connect();

    slow.release();

    await assert.rejects(first, /another wallet was connected/);
    assert.notEqual(wallet.via(), 'example.fake');
  }
});

test('a browser wallet that never answers gives up a resume at fifteen seconds and a prompt at five minutes', async () => {
  const quiet = holding('eth_accounts'), locked = holding('eth_requestAccounts');
  const clock = createMemoryClock(1_800_000_000_000), store = createMemoryStore(JSON.stringify({ via: 'example.fake', wc: null }));
  const ports = { store, transport: createMemoryRelay().transport, clock, ...CRYPTO };
  const resumed = composeWallet(OPTS, { ...ports, wallets: createMemoryWallets([ext(quiet.p)]) }), asked = composeWallet(OPTS, { ...ports, store: createMemoryStore(), wallets: createMemoryWallets([ext(locked.p)]) });
  const first = resumed.resume(); first.catch(() => {});
  const approval = (await asked.connect('example.fake')).approval;
  await tick();

  clock.advance(15000);
  await assert.rejects(first, /did not answer/);
  const second = resumed.resume(); second.catch(() => {});
  clock.advance(285000);

  await assert.rejects(approval, /did not answer/);
  assert.notEqual(second, first);
  assert.deepEqual(quiet.calls, ['eth_accounts', 'eth_accounts']);
});

test('a browser wallet that keeps moving off the page\'s chains is asked back once for each chain', async () => {
  const { p, switches, fire } = roaming(11155111, false);
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;

  for (const c of ['0x1', '0x5', '0x1', '0x5']) fire('chainChanged', c);
  fire('chainChanged', '0xaa36a7'); fire('chainChanged', '0x1');

  assert.deepEqual(switches(), ['0xaa36a7', '0xaa36a7', '0xaa36a7']);
});

test('discovery lists at most twenty wallets', () => {
  const win = new EventTarget() as WalletWindow, p: Provider = { request: async () => null };
  const wallets = createBrowserWallets(win);

  for (let i = 0; i < 25; i++) win.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail: { info: { rdns: 'w' + i, name: 'W' + i }, provider: p } }));

  assert.equal(wallets.list().length, 20);
});

test('a browser wallet the record names but which is gone, or which withdrew every account, does not end a relay session', async () => {
  for (const how of ['gone', 'withdrawn'] as const) {
    const { p, fire } = provider();
    const relay = createMemoryRelay(), store = createMemoryStore(how === 'gone' ? JSON.stringify({ via: 'gone.wallet', wc: null }) : undefined);
    const wallet = composeWallet(OPTS, { store, transport: relay.transport, clock: createSystemClock(), wallets: createMemoryWallets([ext(p)]), ...CRYPTO });
    if (how === 'gone') await wallet.resume();
    else { await (await wallet.connect('example.fake')).approval; fire('accountsChanged', []); }
    const before = relay.published.filter(m => m.tag === 1112).length;

    const { uri, approval } = await wallet.connect();
    handWallet(relay, uri!, () => null, { accounts: ['eip155:11155111:' + ADDR] });
    await approval;
    for (let i = 0; i < 20; i++) await tick();

    assert.equal(wallet.via(), 'relay', how);
    assert.equal(relay.published.filter(m => m.tag === 1112).length, before, how);
    assert.deepEqual(wallet.session()!.accounts, [ADDR], how);
  }
});

test('a provider that throws instead of rejecting is a rejected request', async () => {
  const { p } = provider();
  const throwing: Provider = { ...p, request: a => { if (a.method === 'personal_sign') throw new Error('broken'); return p.request(a); } };
  const { wallet } = setup([ext(throwing)]);
  await (await wallet.connect('example.fake')).approval;

  const asked = wallet.request({ method: 'personal_sign' });

  await assert.rejects(asked, /broken/);
});

test('a browser wallet\'s chain is taken only as a number or a decimal or hex text', async () => {
  const { p, fire } = roaming(11155111);
  const wallet = two([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  const seen: number[] = []; wallet.on('chain', c => seen.push(c));

  for (const c of [true, [8453], '1e2', '0b1', ' 8453', '0x2105']) fire('chainChanged', c);

  assert.deepEqual(seen, [8453]);
});

test('a disconnect while a relay pairing is on offer withdraws it', async () => {
  const { wallet, relay } = setup();
  const { uri, approval } = await wallet.connect();
  approval.catch(() => {});

  await wallet.disconnect();
  handWallet(relay, uri!, () => null, { accounts: ['eip155:11155111:' + ADDR] });
  for (let i = 0; i < 20; i++) await tick();

  await assert.rejects(approval, /withdrawn/);
  assert.equal(wallet.session(), null);
});

test('a relay pairing started over a browser session says the browser session ended', async () => {
  const { p } = provider();
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  const seen: string[] = []; wallet.on('disconnect', () => seen.push('disconnect'));

  await wallet.connect();

  assert.deepEqual(seen, ['disconnect']);
});

test('a browser wallet that gives no account when asked again ends its session and says so', async () => {
  const accounts = [ADDR], { p } = provider(accounts);
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  const seen: string[] = []; wallet.on('disconnect', () => seen.push('disconnect'));
  accounts.length = 0;

  await assert.rejects((await wallet.connect('example.fake')).approval, /no account/);

  assert.deepEqual(seen, ['disconnect']);
  assert.equal(wallet.via(), null);
});

test('a wallet announced under the relay\'s mark or under no id is not listed', async () => {
  const { p } = provider();
  const { wallet } = setup([ext(p, 'relay'), ext(p, ''), ext(p)]);

  const ids = wallet.wallets().map(w => w.id);

  assert.deepEqual(ids, ['example.fake']);
  await assert.rejects(wallet.connect('relay'), /not in this browser/);
});

test('a resume overtaken by a disconnect gives no session', async () => {
  let release = () => {};
  const { p } = provider();
  const slow: Provider = { ...p, request: a => (a.method === 'eth_accounts' ? new Promise(r => { release = () => r([ADDR]); }) : p.request(a)) };
  const relay = createMemoryRelay(), store = createMemoryStore(JSON.stringify({ via: 'example.fake', wc: null }));
  const wallet = composeWallet(OPTS, { store, transport: relay.transport, clock: createSystemClock(), wallets: createMemoryWallets([ext(slow)]), ...CRYPTO });
  const resumed = wallet.resume(); await tick();

  await wallet.disconnect(); release();

  assert.equal(await resumed, null);
});

test('a browser session handed to the page is a copy', async () => {
  const { p } = provider();
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;

  const s = wallet.session()!; s.chain = 1; s.accounts.push(OTHER);

  assert.equal(wallet.session()!.chain, 11155111);
  assert.deepEqual(wallet.session()!.accounts, [ADDR]);
});

test('a store that refuses every write still connects a browser wallet and says so', async () => {
  const { p } = provider();
  const store = { get: () => null, set: () => { throw new Error('full'); } };
  const wallet = composeWallet(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), wallets: createMemoryWallets([ext(p)]), ...CRYPTO });
  const seen: string[] = []; wallet.on('session', () => seen.push('session')); wallet.on('error', () => seen.push('error'));

  const s = await (await wallet.connect('example.fake')).approval;

  assert.deepEqual(s.accounts, [ADDR]);
  assert.deepEqual(seen, ['error', 'session']);
});

test('a browser request naming a chain of 0 or NaN is refused', async () => {
  const { p } = provider();
  const { wallet } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;

  for (const chain of [0, NaN]) await assert.rejects(wallet.request({ method: 'personal_sign', chain }), /not /);
});

test('an account change the wallet reports while it is being connected is kept', async () => {
  const handlers: { [e: string]: (v: unknown) => void } = {};
  const p: Provider = { request: async ({ method }) => { if (method === 'eth_chainId') { handlers['accountsChanged']!([OTHER]); return '0xaa36a7'; } return [ADDR]; }, on(e, f) { handlers[e] = f; } };
  const { wallet } = setup([ext(p)]);

  const s = await (await wallet.connect('example.fake')).approval;

  assert.deepEqual(s.accounts, [OTHER]);
});

test('an overtaken connect to the same wallet does not overwrite the newer one\'s session', async () => {
  const answers: ((v: unknown) => void)[] = [];
  const p: Provider = { request: ({ method }) => (method === 'eth_requestAccounts' ? new Promise(r => answers.push(r)) : Promise.resolve('0xaa36a7')) };
  const { wallet } = setup([ext(p)]);
  const older = (await wallet.connect('example.fake')).approval; older.catch(() => {});
  const newer = (await wallet.connect('example.fake')).approval;

  answers[1]!([OTHER]); await newer;
  answers[0]!([ADDR]); await older.catch(() => {});

  assert.deepEqual(wallet.session()!.accounts, [OTHER]);
});

test('a remembered wallet that gives no account at the resume is not named by via()', async () => {
  const { p } = provider([]);
  const store = createMemoryStore(JSON.stringify({ via: 'example.fake', wc: null }));
  const wallet = composeWallet(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), wallets: createMemoryWallets([ext(p)]), ...CRYPTO });

  await wallet.resume();

  assert.equal(wallet.via(), null);
});

test('a closed wallet writes nothing when a browser wallet speaks', async () => {
  const { p, fire } = provider();
  const { wallet, store } = setup([ext(p)]);
  await (await wallet.connect('example.fake')).approval;
  /* A newer client owns the record now. */
  wallet.close(); store.set('{"via":"newer.fake","wc":null}');

  fire('accountsChanged', []);

  assert.equal(store.get(), '{"via":"newer.fake","wc":null}');
});

test('a provider whose on() threw once is listened to on the next connect', async () => {
  const { p, fire } = provider();
  let fails = 1;
  const odd: Provider = { ...p, on(e, f) { if (fails && fails--) throw new Error('not yet'); p.on!(e, f); } };
  const { wallet } = setup([ext(odd)]);
  await assert.rejects((await wallet.connect('example.fake')).approval);
  await (await wallet.connect('example.fake')).approval;
  const seen: unknown[] = []; wallet.on('accounts', a => seen.push(a));

  fire('accountsChanged', [OTHER]);

  assert.deepEqual(seen, [[OTHER]]);
});

test('what the wallet said before the visitor approved does not override the approval', async () => {
  const handlers: { [e: string]: (v: unknown) => void } = {};
  const p: Provider = { request: async ({ method }) => { if (method === 'eth_requestAccounts') { handlers['accountsChanged']!([]); return [ADDR]; } return '0xaa36a7'; }, on(e, f) { handlers[e] = f; } };
  const { wallet } = setup([ext(p)]);

  const s = await (await wallet.connect('example.fake')).approval;

  assert.deepEqual(s.accounts, [ADDR]);
});

test('a withdrawal that follows the connect\'s last answer at once is heard', async () => {
  for (let d = 0; d < 8; d++) {
    const handlers: { [e: string]: (v: unknown) => void } = {};
    const later = (n: number, f: () => void): void => { if (n) queueMicrotask(() => later(n - 1, f)); else f(); };
    const p: Provider = { request: async ({ method }) => { if (method !== 'eth_chainId') return [ADDR]; later(d, () => handlers['accountsChanged']!([])); return '0xaa36a7'; }, on(e, f) { handlers[e] = f; } };
    const { wallet } = setup([ext(p)]);

    await (await wallet.connect('example.fake')).approval.catch(() => {});
    await new Promise(r => setTimeout(r, 5));

    assert.equal(wallet.session(), null, 'after ' + d + ' microtasks');
  }
});
