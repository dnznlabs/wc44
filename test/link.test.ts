// The relay client through the memory relay, with the wallet's side played by hand over the
// official client's own cipher and key agreement.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decrypt, deriveSymKey, encrypt, generateKeyPair } from '@walletconnect/utils';
import { createMemoryClock } from '../src/adapters/clock/memory.ts';
import { createSystemClock } from '../src/adapters/clock/system.ts';
import { createWebCrypto, createWebRandom } from '../src/adapters/crypto/webcrypto.ts';
import { createMemoryRelay } from '../src/adapters/socket/memory.ts';
import { createMemoryStore } from '../src/adapters/store/memory.ts';
import { composeWalletLink, type LinkPorts, safeIcon } from '../src/core/link.ts';
import { open, seal } from '../src/core/cipher.ts';
import { createEmitter } from '../src/core/emitter.ts';
import type { Clock, Socket } from '../src/core/ports.ts';
import { ADDR, handWallet as wallet, sha } from './hand-wallet.ts';

const CRYPTO = { crypto: createWebCrypto(), random: createWebRandom() };
const OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const OPTS = { projectId: 'test', chains: [1, 8453], metadata: { name: 'unit', url: 'https://dapp.example' } };
const tick = () => new Promise(r => setTimeout(r, 5));
const until = async (f: () => unknown) => { for (let i = 0; i < 400 && !f(); i++) await tick(); assert.ok(f(), 'timed out'); };

function setup(clock: Clock = createSystemClock()) {
  const relay = createMemoryRelay(), store = createMemoryStore();
  const ports: LinkPorts = { store, transport: relay.transport, clock, ...CRYPTO };
  return { relay, store, ports, link: composeWalletLink(OPTS, ports) };
}

test('connect gives a pairing link whose topic is the hash of its key, good for five minutes', async () => {
  const { link } = setup(createMemoryClock(1_800_000_000_000));

  const { uri } = await link.connect();

  const m = /^wc:([0-9a-f]{64})@2\?expiryTimestamp=(\d+)&relay-protocol=irn&symKey=([0-9a-f]{64})$/.exec(uri);
  assert.ok(m);
  assert.equal(m[1], sha(m[3]!));
  assert.equal(Number(m[2]), 1_800_000_000 + 300);
});

test('the proposal on the pairing topic asks for the chains and nothing as required', async () => {
  const { link, relay } = setup();

  const { uri } = await link.connect();

  const sent = relay.published[0]!, symKey = uri.split('symKey=')[1]!;
  const p = JSON.parse(decrypt({ symKey, encoded: sent.message }));
  assert.equal(sent.topic, uri.slice(3, 67)); assert.equal(sent.tag, 1100);
  assert.equal(p.method, 'wc_sessionPropose');
  assert.deepEqual(p.params.requiredNamespaces, {});
  assert.deepEqual(p.params.optionalNamespaces.eip155.chains, ['eip155:1', 'eip155:8453']);
  assert.deepEqual(p.params.proposer.metadata, OPTS.metadata);
});

test('the relay is opened with the sign-in, the project and a client name', async () => {
  const { link, relay } = setup();

  await link.connect();

  const u = new URL(relay.urls[0]!);
  assert.equal(u.origin + u.pathname, 'wss://relay.walletconnect.org/');
  assert.equal(u.searchParams.get('projectId'), 'test');
  assert.equal(u.searchParams.get('auth')!.split('.').length, 3);
  assert.match(u.searchParams.get('ua')!, /^wc-2\/js-/);
});

test('an approval settles the session with the wallet\'s accounts, chains and name, on the first of the page\'s chains', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const sessions: unknown[] = []; link.on('session', s => sessions.push(s));

  wallet(relay, uri, () => null);
  const session = await approval;

  assert.deepEqual(session.accounts, [ADDR]);
  assert.deepEqual(session.chains, [8453, 1]);
  assert.equal(session.chain, 1);
  assert.equal(session.wallet.name, 'Hand Wallet');
  assert.equal(link.wake(), 'hand://');
  assert.deepEqual(sessions, [session]);
  await until(() => relay.published.some(p => p.tag === 1103));
});

test('a declined proposal rejects the approval with the wallet\'s code', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const symKey = uri.split('symKey=')[1]!, sent = JSON.parse(decrypt({ symKey, encoded: relay.published[0]!.message }));

  relay.peer().publish(uri.slice(3, 67), encrypt({ symKey, message: JSON.stringify({ id: sent.id, jsonrpc: '2.0', error: { code: 5000, message: 'User rejected.' } }) }), 1101);

  await assert.rejects(approval, (e: Error & { code?: number }) => e.code === 5000 && e.message === 'User rejected.');
  assert.equal(link.session(), null);
});

test('a request goes to the session\'s chain unless one is named, and resolves with the answer', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => ({ result: '0xfeed' }));
  await approval;

  const a = await link.request({ method: 'personal_sign', params: ['0x00', ADDR] });
  const b = await link.request({ method: 'eth_sendTransaction', params: [{}], chain: 8453 });

  assert.equal(a, '0xfeed'); assert.equal(b, '0xfeed');
  assert.deepEqual(w.seen, [{ method: 'personal_sign', chainId: 'eip155:1' }, { method: 'eth_sendTransaction', chainId: 'eip155:8453' }]);
});

test('a refusal rejects the request with the wallet\'s code', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => ({ error: { code: 4001, message: 'no' } }));
  await approval;

  const asked = link.request({ method: 'personal_sign', params: [] });

  await assert.rejects(asked, (e: Error & { code?: number }) => e.code === 4001 && e.message === 'no');
});

test('a request with no session is refused without touching the relay', async () => {
  const { link, relay } = setup();

  await assert.rejects(link.request({ method: 'personal_sign' }), /no wallet connected/);

  assert.deepEqual(relay.urls, []);
});

test('the wallet\'s chain and account events move the session and are announced', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  const chains: number[] = [], accounts: string[][] = [];
  link.on('chain', c => chains.push(c)); link.on('accounts', a => accounts.push(a));

  w.send({ id: 90, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'chainChanged', data: 1 }, chainId: 'eip155:1' } }, 1110);
  w.send({ id: 91, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'accountsChanged', data: ['eip155:1:' + OTHER, 'eip155:1:0xabc', 7] }, chainId: 'eip155:1' } }, 1110);
  await until(() => accounts.length);

  /* Already on chain 1, so the chain event moves nothing and announces nothing. */
  assert.deepEqual(chains, []); assert.deepEqual(accounts, [[OTHER]]);
  assert.equal(link.session()!.chain, 1); assert.deepEqual(link.session()!.accounts, [OTHER]);
  await until(() => relay.published.filter(p => p.tag === 1111).length === 2);
});

test('a second client over the same store resumes the session and collects a late answer as an event', async () => {
  const { link, relay, ports } = setup();
  const { uri, approval } = await link.connect();
  let release = () => {};
  const w = wallet(relay, uri, () => null);
  await approval;
  const lost = link.request({ method: 'eth_sendTransaction', params: [{}] }); lost.catch(() => {});
  await until(() => w.seen.length);
  link.close();
  await tick();
  release = () => w.send({ id: lost.id, jsonrpc: '2.0', result: '0xlate' }, 1109);

  release();
  const again = composeWalletLink(OPTS, ports), late: unknown[] = [];
  again.on('result', r => late.push(r));
  const session = await again.resume();
  await until(() => late.length);

  assert.deepEqual(session!.accounts, [ADDR]);
  assert.deepEqual(late, [{ id: lost.id, method: 'eth_sendTransaction', result: '0xlate', error: null }]);
});

test('a waiting request survives a dropped socket and resolves once the client is back', async () => {
  const clock = createMemoryClock(1_800_000_000_000);
  const { relay, link } = setup(clock);
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  const held = link.request({ method: 'eth_sendTransaction', params: [{}] });
  await until(() => w.seen.length);

  relay.drop();
  await tick();
  w.send({ id: held.id, jsonrpc: '2.0', result: '0xheld' }, 1109);
  const before = relay.urls.length;
  clock.advance(1000);

  assert.equal(await held, '0xheld');
  assert.equal(before, 1); assert.equal(relay.urls.length, 2);
});

test('wake leads only to a wallet app by its bare scheme, or to an https link', async () => {
  const cases: [redirect: { native?: string; universal?: string }, wake: string | null][] = [
    [{ native: 'hand://' }, 'hand://'], [{ native: 'hand://wc?uri=x' }, null], [{ native: 'hand:' }, null], [{ native: 'https://' }, null], [{ native: 'javascript://' }, null], [{ native: 'intent://' }, 'intent://'],
    [{ universal: 'https://wallet.example/wc' }, 'https://wallet.example/wc'], [{ universal: 'http://wallet.example/wc' }, null], [{ universal: 'tg://resolve' }, null], [{ universal: 'https://wallet.example/a b' }, null],
    [{ native: 'hand://x', universal: 'https://wallet.example/wc' }, 'https://wallet.example/wc'],
  ];
  const got: unknown[] = [];

  for (const [redirect] of cases) {
    const { link, relay } = setup();
    const { uri, approval } = await link.connect();
    wallet(relay, uri, () => null, { metadata: { name: 'W', redirect } });
    await approval;
    got.push(link.wake());
  }

  assert.deepEqual(got, cases.map(c => c[1]));
});

test('a garbled first answer to a proposal does not keep a good one out', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const symKey = uri.split('symKey=')[1]!, pairing = uri.slice(3, 67), sent = JSON.parse(decrypt({ symKey, encoded: relay.published[0]!.message }));
  const peer = relay.peer();
  peer.publish(pairing, encrypt({ symKey, message: JSON.stringify({ id: sent.id, jsonrpc: '2.0', result: { responderPublicKey: 'zz' } }) }), 1101);
  await quiet();

  wallet(relay, uri, () => null);

  assert.deepEqual((await approval).accounts, [ADDR]);
});

for (const scheme of ['javascript:', 'JavaScript:', '  javascript:', 'java\tscript:', 'data:', 'vbscript:', 'blob:', 'file:', '/relative', '']) {
  test('wake gives nothing for a redirect of ' + JSON.stringify(scheme), async () => {
    const { link, relay } = setup();
    const { uri, approval } = await link.connect();
    wallet(relay, uri, () => null, { metadata: { name: 'Hostile', redirect: { native: scheme + 'alert(1)', universal: scheme + 'alert(2)' } } });

    const session = await approval;

    assert.equal(link.wake(), null);
    assert.equal(session.wallet.redirect, undefined);
  });
}

test('a pairing offered is given again until it is answered, and by a link made later on the same store', async () => {
  const { link, relay, ports } = setup();
  const before = link.pairing();
  const { uri, approval } = await link.connect();
  const offered = link.pairing(), reloaded = composeWalletLink(OPTS, ports).pairing();

  wallet(relay, uri, () => null); await approval;

  assert.equal(before, null); assert.equal(offered, uri); assert.equal(reloaded, uri); assert.equal(link.pairing(), null);
});

test('a pairing past its time is not offered', async () => {
  const clock = createMemoryClock(1_800_000_000_000), { link } = setup(clock);
  const { uri } = await link.connect();

  const offered = link.pairing(); clock.advance(301_000);

  assert.equal(offered, uri); assert.equal(link.pairing(), null);
});

test('asking counts the requests the wallet has not answered, and says so each time it changes', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, method => (method === 'eth_chainId' ? { result: '0x1' } : null));
  await approval;
  const told: number[] = []; link.on('asking', n => told.push(n));

  link.request({ method: 'personal_sign', params: [] }).catch(() => {});
  const waiting = link.asking();
  await link.request({ method: 'eth_chainId', params: [] });

  assert.equal(waiting, 1); assert.deepEqual(told, [1, 2, 1]); assert.equal(link.asking(), 1);
});

test('a request the wallet has had for longer than it was given is no longer counted', async () => {
  const clock = createMemoryClock(1_800_000_000_000), { link, relay } = setup(clock);
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await approval;
  link.request({ method: 'personal_sign', params: [] }).catch(() => {});

  const before = link.asking(); clock.advance(301_000);

  assert.equal(before, 1); assert.equal(link.asking(), 0);
});

test('wake prefers a wallet\'s own scheme to its https link', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null, { metadata: { redirect: { native: 'hand://', universal: 'https://wallet.example/wc' } } });

  await approval;

  assert.equal(link.wake(), 'hand://');
});

test('wake falls back to the https link when the wallet names no scheme', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null, { metadata: { redirect: { universal: 'https://wallet.example/wc' } } });

  await approval;

  assert.equal(link.wake(), 'https://wallet.example/wc');
});

test('a settle keeps only accounts that are an address on a numbered chain, and metadata that is text', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null, {
    metadata: { name: { toString: 'x' }, url: 7, icons: ['https://wallet.example/i.png', { src: 'x' }], description: 'd' },
    accounts: ['eip155:1:' + ADDR, 'eip155:1:<img src=x>', 'eip155:x:' + ADDR, 'eip155:0:' + ADDR, 'solana:1:' + ADDR, 12, null],
  });

  const session = await approval;

  assert.deepEqual(session.accounts, [ADDR]); assert.deepEqual(session.chains, [1]); assert.equal(session.chain, 1);
  assert.deepEqual(session.wallet, { description: 'd', icons: ['https://wallet.example/i.png'] });
});

test('a wallet\'s url is kept only as an https link, and its icons as safeIcon does', async () => {
  const values: unknown[] = ['https://wallet.example', ' https://wallet.example/a ', 'http://wallet.example', 'wallet://open', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'data:image/svg+xml,<svg/>', 'DATA:image/png;base64,AAAA', 'https://wallet.example/i.png', 'HTTPS://wallet.example/i.png', ' https://wallet.example/i.png', 'blob:https://x/1', 'file:///etc/passwd', 'vbscript:x', '//wallet.example', 'wallet.example', '', '<img src=x onerror=alert(1)>', 7, null, { toString: () => 'https://x' }, ['https://x']];

  /* This list is the rule: https, or an image carried in the link itself, and nothing else. */
  assert.deepEqual(values.filter(safeIcon), ['https://wallet.example', 'data:image/svg+xml,<svg/>', 'DATA:image/png;base64,AAAA', 'https://wallet.example/i.png', 'HTTPS://wallet.example/i.png']);

  for (const url of values) {
    const { link, relay } = setup();
    const { uri, approval } = await link.connect();
    wallet(relay, uri, () => null, { metadata: { url, icons: values } });

    const { wallet: kept } = await approval;

    assert.equal(kept.url, typeof url === 'string' && /^https:\/\/[^\s"'<>\\]+$/i.test(url) ? url : undefined);
    assert.deepEqual(kept.icons, values.filter(safeIcon));
  }
});

test('an update that names no valid account is ignored: the accounts stay and no event follows', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, m => (m === 'personal_sign' ? { result: '0xsig' } : null));
  await approval;
  const events: string[][] = []; link.on('accounts', a => events.push(a));

  for (const [i, namespaces] of [undefined, {}, { eip155: { accounts: [] } }, { eip155: { accounts: ['eip155:1:<img src=x>', 'solana:1:' + ADDR, 7] } }, { solana: { accounts: ['solana:1:' + ADDR] } }].entries()) w.send({ id: 500 + i, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces } }, 1104);
  await link.request({ method: 'personal_sign', params: [] });

  assert.deepEqual(link.session()!.accounts, [ADDR]);
  assert.deepEqual(events, []);
});

test('an update that names a valid account replaces the accounts and says so', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  const events: string[][] = []; link.on('accounts', a => events.push(a));
  const other = '0x' + '1'.repeat(40);

  w.send({ id: 600, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:1:' + other] } } } }, 1104);
  await until(() => events.length);

  assert.deepEqual(events, [[other]]);
  assert.deepEqual(link.session()!.accounts, [other]);
});

test('an update after an accounts event wins: the newest valid list is the session\'s', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  const events: string[][] = []; link.on('accounts', a => events.push(a));
  const first = '0x' + '1'.repeat(40), second = '0x' + '2'.repeat(40);

  w.send({ id: 700, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'accountsChanged', data: ['eip155:1:' + first] }, chainId: 'eip155:1' } }, 1110);
  w.send({ id: 701, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:1:' + second] } } } }, 1104);
  await until(() => events.length === 2);

  assert.deepEqual(events, [[first], [second]]);
  assert.deepEqual(link.session()!.accounts, [second]);
});

test('an accounts event that names no valid address changes nothing', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, m => (m === 'personal_sign' ? { result: '0xsig' } : null));
  await approval;
  const events: string[][] = []; link.on('accounts', a => events.push(a));

  for (const [i, data] of [[], ['eip155:1:0xabc', 7], 'x', null].entries()) w.send({ id: 800 + i, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'accountsChanged', data }, chainId: 'eip155:1' } }, 1110);
  await link.request({ method: 'personal_sign', params: [] });

  assert.deepEqual(link.session()!.accounts, [ADDR]);
  assert.deepEqual(events, []);
});

test('a wallet on a chain the page never asked for does not move the session off the one it did', async () => {
  const relay = createMemoryRelay(), link = composeWalletLink({ ...OPTS, chains: [11155111] }, { store: createMemoryStore(), transport: relay.transport, clock: createSystemClock(), ...CRYPTO });
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => ({ result: '0xfeed' }), { accounts: ['eip155:1:' + ADDR, 'eip155:11155111:' + ADDR] });
  const session = await approval, chains: number[] = []; link.on('chain', c => chains.push(c));

  w.send({ id: 400, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'chainChanged', data: '0x1' }, chainId: 'eip155:1' } }, 1110);
  await until(() => relay.published.some(p => p.tag === 1111));
  await link.request({ method: 'eth_sendTransaction', params: [{}] });

  assert.equal(session.chain, 11155111); assert.deepEqual(chains, []); assert.equal(link.session()!.chain, 11155111);
  assert.deepEqual(w.seen, [{ method: 'eth_sendTransaction', chainId: 'eip155:11155111' }]);
});

test('a chain event that is not a positive whole number changes nothing', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  const chains: number[] = []; link.on('chain', c => chains.push(c));

  for (const [i, data] of ['x', -1, 1.5, null, {}].entries()) w.send({ id: 200 + i, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'chainChanged', data } } }, 1110);
  w.send({ id: 300, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'chainChanged', data: '0x2105' } } }, 1110);
  await until(() => chains.length);

  assert.deepEqual(chains, [8453]); assert.equal(link.session()!.chain, 8453);
});

test('a message with nothing the protocol names is an error event, and the session carries on', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, m => (m === 'personal_sign' ? { result: '0xsig' } : null));
  await approval;
  const errors: Error[] = []; link.on('error', e => errors.push(e));

  w.send({ id: 400, jsonrpc: '2.0', method: 'wc_sessionUpdate' }, 1104);
  w.send({ id: 401, jsonrpc: '2.0', method: 'wc_sessionEvent', params: 'nonsense' }, 1110);
  w.send(null, 1110);

  assert.equal(await link.request({ method: 'personal_sign', params: [] }), '0xsig');
  assert.deepEqual(link.session()!.accounts, [ADDR]);
  assert.ok(errors.length >= 1);
});

test('resume forgets a pairing and a session that have expired', async () => {
  const clock = createMemoryClock(1_800_000_000_000);
  const { link, relay, ports, store } = setup(clock);
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await approval;
  link.close();

  clock.advance(2_200_000_001_000);
  const session = await composeWalletLink(OPTS, ports).resume();

  assert.equal(session, null);
  assert.equal(JSON.parse(store.get()!).session, null);
});

test('a stored session on a browser without the curves is refused in plain words, with no socket', async () => {
  const { link, relay, ports } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await approval;
  link.close();
  const opened = relay.urls.length;

  const below = composeWalletLink(OPTS, { ...ports, crypto: { ...ports.crypto, available: async () => false } });

  await assert.rejects(below.resume(), /cannot reach a wallet by relay/);
  assert.equal(relay.urls.length, opened);
});

test('a store holding something that is not a record is treated as empty', async () => {
  const relay = createMemoryRelay(), store = createMemoryStore('{not json');

  const link = composeWalletLink(OPTS, { store, transport: relay.transport, clock: createSystemClock(), ...CRYPTO });

  assert.equal(await link.resume(), null);
  assert.equal(link.session(), null);
});

test('disconnect tells the wallet, forgets the session and announces it', async () => {
  const { link, relay, store } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await approval;
  let gone = 0; link.on('disconnect', () => gone++);

  await link.disconnect();

  assert.equal(link.session(), null); assert.equal(gone, 1);
  assert.equal(JSON.parse(store.get()!).session, null);
  assert.equal(relay.published.at(-1)!.tag, 1112);
});

test('a link for each well-known wallet carries the pairing, and the last is the bare link', () => {
  const { link } = setup();

  const links = link.links('wc:abc@2?x=1&y=2');

  assert.deepEqual(links.map(l => l.name), ['MetaMask', 'Trust', 'Rainbow', 'Any wallet']);
  assert.equal(links[0]!.href, 'https://metamask.app.link/wc?uri=wc%3Aabc%402%3Fx%3D1%26y%3D2');
  assert.equal(links[1]!.href, 'trust://wc?uri=wc%3Aabc%402%3Fx%3D1%26y%3D2');
  assert.equal(links[3]!.href, 'wc:abc@2?x=1&y=2');
});

test('a pairing, a request and a disconnect open no socket: WebSocket is a stub that throws', async () => {
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class { constructor() { throw new Error('a socket was opened'); } } as unknown as typeof WebSocket;
  try {
    const { link, relay } = setup();

    const { uri, approval } = await link.connect();
    wallet(relay, uri, () => ({ result: '0xfeed' }));
    const session = await approval;
    const answer = await link.request({ method: 'personal_sign', params: ['0x00', ADDR] });
    await link.disconnect();

    assert.deepEqual(session.accounts, [ADDR]);
    assert.equal(answer, '0xfeed');
    assert.equal(link.session(), null);
    assert.deepEqual([...new Set(relay.published.map(p => p.tag))].sort(), [1100, 1101, 1102, 1103, 1108, 1109, 1112]);
    assert.throws(() => new WebSocket('ws://127.0.0.1:1'), /a socket was opened/);
  } finally { globalThis.WebSocket = real; }
});

test('switch moves the session among the approved chains without asking the wallet, and requests follow', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => ({ result: '0xfeed' }), { accounts: ['eip155:8453:' + ADDR, 'eip155:1:' + ADDR, 'eip155:10:' + ADDR] });
  await approval;
  const seen: number[] = [];
  link.on('chain', c => seen.push(c));

  await link.switch(8453);
  await link.request({ method: 'personal_sign', params: ['0x00', ADDR] });
  await assert.rejects(link.switch(10), /has not approved chain 10/);

  assert.deepEqual(seen, [8453]);
  assert.equal(link.session()!.chain, 8453);
  assert.deepEqual(w.seen, [{ method: 'personal_sign', chainId: 'eip155:8453' }]);
});

test('switch refuses a chain the wallet left out of its approval', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null, { accounts: ['eip155:8453:' + ADDR] });
  await approval;

  await assert.rejects(link.switch(1), /has not approved chain 1/);

  assert.equal(link.session()!.chain, 8453);
});

const event = (id: number, name: string, data: unknown) => ({ id, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name, data }, chainId: 'eip155:1' } });
const settled = async (says: Parameters<typeof wallet>[3] = {}, clock?: Clock, answer: Parameters<typeof wallet>[2] = () => ({ result: '0xfeed' })) => {
  const s = setup(clock), { uri, approval } = await s.link.connect();
  const w = wallet(s.relay, uri, answer, says);
  return { ...s, w, approval, session: says.hold ? null : await approval.catch(() => null) };
};
const quiet = async () => { for (let i = 0; i < 20; i++) await tick(); };

test('a message the relay hands over again after a reload is not acted on twice', async () => {
  const { link, relay, ports, w } = await settled();
  const at = relay.published.length;
  w.send(event(500, 'accountsChanged', ['eip155:1:' + OTHER]), 1110);
  await until(() => link.session()!.accounts[0] === OTHER);
  w.send(event(501, 'accountsChanged', ['eip155:1:' + ADDR]), 1110);
  await until(() => link.session()!.accounts[0] === ADDR);
  link.close();
  const again = composeWalletLink(OPTS, ports), seen: string[] = [];
  again.on('accounts', () => seen.push('accounts')); again.on('session', () => seen.push('session'));
  await again.resume();

  w.replay(at); w.replay(relay.published.findIndex(m => m.tag === 1102));
  await quiet();

  assert.deepEqual(again.session()!.accounts, [ADDR]);
  assert.deepEqual(seen, []);
});

test('a request older than the fifty newest handled is not new either', async () => {
  const { link, w } = await settled();
  for (let i = 0; i < 50; i++) w.send(event(1000 + i, 'chainChanged', i % 2 ? 1 : 8453), 1110);
  await until(() => link.session()!.chain === 1);

  w.send(event(90, 'chainChanged', 8453), 1110);
  await quiet();

  assert.equal(link.session()!.chain, 1);
});

test('a second settle is ignored, and an update before the first is taken after it', async () => {
  const { link, w, approval } = await settled({ hold: true });
  const seen: string[] = []; link.on('session', () => seen.push('session')); link.on('accounts', () => seen.push('accounts'));
  w.send({ id: 60, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:1:' + OTHER] } } } }, 1104);
  await quiet();
  const before = link.session();

  w.settle(); await approval;
  w.settle(78, ['eip155:1:' + OTHER]);
  await quiet();

  assert.equal(before, null);
  assert.deepEqual(link.session()!.accounts, [OTHER]);
  assert.deepEqual(seen, ['session', 'accounts']);
});

test('a refusal that comes after the wallet gave its key does not end the pairing', async () => {
  const { link, w, approval } = await settled({ hold: true });
  await quiet();

  w.refuse(); await quiet();
  w.settle();

  assert.deepEqual((await approval).accounts, [ADDR]);
  assert.deepEqual(link.session()!.accounts, [ADDR]);
});

test('a settle with nobody on the page\'s chains, or with no end, is refused and leaves no session', async () => {
  for (const says of [{ accounts: ['eip155:10:' + ADDR] }, { accounts: ['nobody'] }, { expiry: undefined }, { expiry: 0 }, { expiry: 'never' }, { expiry: 1 }]) {
    const { link, approval, store, relay } = await settled({ ...says, hold: false });

    await assert.rejects(approval, /approved no account on this page's chains/);
    await until(() => relay.published.some(m => m.tag === 1112));
    assert.equal(link.session(), null);
    assert.equal(JSON.parse(store.get()!).session, null);
  }
});

test('a session ends at its expiry, which a wallet can move later but not past a week from now', async () => {
  const clock = createMemoryClock(1_800_000_000_000), now = 1_800_000_000, week = 604800;
  const { link, w, session } = await settled({ expiry: now + 1000 }, clock);
  const gone: string[] = []; link.on('disconnect', () => gone.push('gone'));
  const extend = (id: number, expiry: unknown) => w.send({ id, jsonrpc: '2.0', method: 'wc_sessionExtend', params: { expiry } }, 1106);

  extend(1, now + 10); extend(2, 'never'); await quiet();
  const kept = link.session()!.expiry;
  extend(3, 4_000_000_000); await until(() => link.session()!.expiry !== kept);
  const capped = link.session()!.expiry;
  clock.advance(week * 1000 + 1000);

  assert.equal(session!.expiry, now + 1000);
  assert.equal(kept, now + 1000);
  assert.equal(capped, now + week);
  assert.equal(link.session(), null);
  assert.deepEqual(gone, ['gone']);
  await assert.rejects(link.request({ method: 'personal_sign' }), /no wallet connected/);
});

test('a chain or an account event is kept only within the session\'s own chains', async () => {
  const { link, w } = await settled({ accounts: ['eip155:8453:' + ADDR] });
  const seen: unknown[] = []; link.on('chain', c => seen.push(c)); link.on('accounts', a => seen.push(a));

  w.send(event(10, 'chainChanged', 1), 1110);
  w.send(event(11, 'chainChanged', [8453]), 1110);
  w.send(event(12, 'accountsChanged', ['eip155:1:' + OTHER, 'eip155:10:' + OTHER]), 1110);
  await quiet();
  w.send(event(13, 'accountsChanged', ['eip155:8453:' + OTHER]), 1110);
  await until(() => seen.length > 0);

  assert.deepEqual(seen, [[OTHER]]);
  assert.equal(link.session()!.chain, 8453);
});

test('a request that names a chain the page did not ask for, or the wallet did not approve, is not sent', async () => {
  const { link, relay, w } = await settled({ accounts: ['eip155:8453:' + ADDR] });
  const sent = relay.published.length;

  await assert.rejects(link.request({ method: 'personal_sign', chain: 10 }), /has not approved chain 10/);
  await assert.rejects(link.request({ method: 'personal_sign', chain: 1 }), /has not approved chain 1/);

  assert.equal(relay.published.length, sent);
  assert.deepEqual(w.seen, []);
});

test('an answer whose id is not a number answers nothing', async () => {
  const { link, w } = await settled();
  const results: unknown[] = []; link.on('result', r => results.push(r)); link.on('error', () => {});

  for (const id of ['constructor', '__proto__', 'toString', null, 1.5]) w.send({ id, jsonrpc: '2.0', result: '0xbad' }, 1109);
  await quiet();

  assert.deepEqual(results, []);
  assert.equal(await link.request({ method: 'personal_sign' }), '0xfeed');
});

test('a stored record that is not the shape this client writes is no record', async () => {
  const good = await settled(), text = good.store.get()!, rec = JSON.parse(text);
  good.link.close();
  const from = (v: unknown) => composeWalletLink(OPTS, { ...good.ports, store: createMemoryStore(typeof v === 'string' ? v : JSON.stringify(v)) });

  const bad = [{ ...rec, reqs: null }, { ...rec, session: { ...rec.session, key: 'zz' } }, { ...rec, session: { ...rec.session, chain: undefined } }, { ...rec, session: { ...rec.session, topic: 'x'.repeat(5000) } }, { ...rec, pending: { topic: 1 } }, { ...rec, session: { ...rec.session, done: 'x' } }, { ...rec, rk: 7 }, { ...rec, session: { ...rec.session, done: Array.from({ length: 51 }, (_, i) => i) } }, { ...rec, reqs: { 1: 7 } }, { ...rec, pending: null, session: { ...rec.session, settled: false } }, { ...rec, byes: [{ topic: 'x', key: 'y', expiry: 1 }] }, { ...rec, byes: Array.from({ length: 9 }, () => ({ topic: 'a'.repeat(64), key: 'b'.repeat(64), expiry: 1 })) }, { ...rec, byes: [null] }, [], 'null', '7'];

  assert.deepEqual(from(text).session()!.accounts, [ADDR]);
  for (const v of bad) { const link = from(v); assert.equal(link.session(), null); assert.equal(link.asking(), 0); assert.equal(link.pairing(), null); }
});

/** A socket that opens when `opens`, and answers nothing. */
function mute(opens = true): Socket & { closed: boolean } {
  let state = 0;
  const sock: Socket & { closed: boolean } = {
    get readyState() { return state; }, closed: false,
    onopen: null, onmessage: null, onerror: null, onclose: null,
    send() {}, close() { if (state === 3) return; state = 3; sock.closed = true; queueMicrotask(() => sock.onclose && sock.onclose()); },
  };
  if (opens) queueMicrotask(() => { state = 1; if (sock.onopen) sock.onopen(); });
  return sock;
}
const AT = 1_800_000_000_000;
const stepping = async (clock: { advance(ms: number): void }, seconds: number) => { for (let i = 0; i < seconds; i++) { clock.advance(1000); await tick(); } };

test('a relay that opens and then answers nothing is hung up on, and the next call starts afresh', async () => {
  const clock = createMemoryClock(AT), relay = createMemoryRelay(), socks: ReturnType<typeof mute>[] = [];
  let dead = true;
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), clock, ...CRYPTO, transport: url => { if (!dead) return relay.transport(url); const m = mute(); socks.push(m); return m; } });
  const first = link.connect(); first.catch(() => {});
  await quiet();

  clock.advance(15000);

  await assert.rejects(first, /the relay did not answer/);
  assert.deepEqual(socks.map(m => m.closed), [true]);
  dead = false;
  assert.match((await link.connect()).uri, /^wc:/);
});

test('a relay that never opens is given up on', async () => {
  const clock = createMemoryClock(AT), socks: ReturnType<typeof mute>[] = [];
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), clock, ...CRYPTO, transport: () => { const m = mute(false); socks.push(m); return m; } });
  const first = link.connect(); first.catch(() => {});
  await quiet();

  clock.advance(15000);

  await assert.rejects(first, /relay unreachable/);
  assert.deepEqual(socks.map(m => m.closed), [true]);
});

test('a request the wallet never answers is given up on after its five minutes, and a late answer is an event', async () => {
  const clock = createMemoryClock(AT);
  const { link, w, store } = await settled({}, clock, () => null);
  const told: number[] = [], results: unknown[] = []; link.on('asking', n => told.push(n)); link.on('result', r => results.push(r));
  const waiting = link.request({ method: 'eth_sendTransaction', params: [{}] }); waiting.catch(() => {});
  const id = waiting.id!;
  await quiet();

  clock.advance(300000);

  await assert.rejects(waiting, /the wallet did not answer/);
  assert.equal(link.asking(), 0);
  assert.equal(told.at(-1), 0);
  w.send({ id, jsonrpc: '2.0', result: '0xhash' }, 1109);
  await quiet();
  assert.deepEqual(results, [{ id, method: 'eth_sendTransaction', result: '0xhash', error: null }]);
  assert.deepEqual(JSON.parse(store.get()!).reqs, {});
});

test('only the newest fifty requests are kept for a late answer', async () => {
  const { link, store } = await settled({}, createMemoryClock(AT), () => null);
  const ids = Array.from({ length: 51 }, () => { const r = link.request({ method: 'personal_sign' }); r.catch(() => {}); return String(r.id); });
  await quiet();

  const kept = Object.keys(JSON.parse(store.get()!).reqs);

  assert.deepEqual(kept.sort(), ids.slice(1).sort());
});

test('a pairing nobody takes rejects its approval when it expires', async () => {
  const clock = createMemoryClock(AT);
  const { link, store } = setup(clock);
  const { approval } = await link.connect();

  clock.advance(300000);

  await assert.rejects(approval, /the pairing expired/);
  assert.equal(link.pairing(), null);
  assert.equal(JSON.parse(store.get()!).pending, null);
});

test('a new pairing tells whoever waited on the one it replaces, and on the session it ends', async () => {
  const { link, relay } = setup();
  const one = await link.connect();
  const two = await link.connect();
  const w = wallet(relay, two.uri, () => null);
  await two.approval;
  const waiting = link.request({ method: 'personal_sign' }); waiting.catch(() => {});
  await until(() => w.seen.length === 1);

  const three = await link.connect();

  await assert.rejects(one.approval, /a new pairing was started/);
  await assert.rejects(waiting, /the wallet disconnected/);
  assert.equal(link.pairing(), three.uri);
});

test('the socket is reopened more slowly each time, and no longer once the pairing has expired', async () => {
  const clock = createMemoryClock(AT), relay = createMemoryRelay();
  let dead = false; const tries: number[] = [];
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), clock, ...CRYPTO, transport: url => {
    if (!dead) return relay.transport(url);
    tries.push((clock.now() - AT) / 1000);
    const m = mute(false); queueMicrotask(() => m.onerror && m.onerror()); return m;
  } });
  await link.connect();
  dead = true; relay.drop();
  await quiet();

  await stepping(clock, 400);

  assert.deepEqual(tries, [1, 3, 7, 15, 31, 61, 91, 121, 151, 181, 211, 241, 271]);
});

test('a frame that does not authenticate is reported once however often it comes, a long one included', async () => {
  const { link, relay, w } = await settled();
  const errors: Error[] = []; link.on('error', e => errors.push(e));
  const peer = relay.peer(), junk = Buffer.concat([Buffer.from([0]), Buffer.alloc(60, 7)]).toString('base64');

  peer.publish(w.topic(), junk, 1109); peer.publish(w.topic(), junk, 1109);
  await quiet();
  const twice = errors.length;
  peer.publish(w.topic(), 'A'.repeat(262145), 1109);
  await quiet();

  assert.equal(twice, 1);
  assert.equal(errors.length, 2);
  assert.equal(await link.request({ method: 'personal_sign' }), '0xfeed');
});

test('a message too long for the tag\'s length field is refused before any work', () => {
  /* A view that claims four gibibytes without them: only its length is read before the refusal. */
  const huge = Object.defineProperty(new Uint8Array(32), 'length', { value: 0x100000000 + 16 });

  assert.throws(() => open(new Uint8Array(32), new Uint8Array(12), huge), /too long/);
  assert.throws(() => seal(new Uint8Array(32), new Uint8Array(12), huge), /too long/);
});

test('a listener that throws stops neither the other listeners nor the emitter', async () => {
  const { on, emit } = createEmitter<{ ping: number }>(), seen: number[] = [], unhandled: unknown[] = [];
  /* The error is left unhandled on purpose, which the test runner would count as this test failing. */
  const catcher = (e: unknown) => unhandled.push(e), theirs = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection'); process.on('unhandledRejection', catcher);
  on('ping', () => { throw new Error('mine'); }); on('ping', n => seen.push(n));

  emit('ping', 1); emit('ping', 2);
  await quiet();
  process.off('unhandledRejection', catcher); for (const f of theirs) process.on('unhandledRejection', f);

  assert.deepEqual(seen, [1, 2]);
  assert.equal(unhandled.length, 2);
});

/** A transport whose sockets can be watched: `sent` is every frame sent, and `refuse(f)` answers a
    frame with an error instead of sending it. */
function watched(relay: ReturnType<typeof createMemoryRelay>, refuse: (f: any) => boolean = () => false) {
  const socks: (Socket & { sent: any[] })[] = [];
  const transport = (url: string) => {
    const sock = relay.transport(url) as Socket & { sent: any[] }, send = sock.send.bind(sock);
    sock.sent = [];
    sock.send = (d: string) => { const f = JSON.parse(d); sock.sent.push(f); if (!refuse(f)) return send(d); queueMicrotask(() => sock.onmessage!({ data: JSON.stringify({ id: f.id, jsonrpc: '2.0', error: { message: 'no' } }) } as MessageEvent)); };
    socks.push(sock); return sock;
  };
  return { transport, socks };
}

test('relay calls made in one millisecond each get an id of their own', async () => {
  const relay = createMemoryRelay(), t = watched(relay);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createMemoryClock(AT), ...CRYPTO });
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => ({ result: '0xfeed' }));
  await approval;

  await Promise.all([1, 2, 3].map(() => link.request({ method: 'personal_sign' })));
  await link.disconnect();

  const ids = t.socks.flatMap(x => x.sent).filter(f => f.method).map(f => f.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(link.session(), null);
});

test('a relay that refuses the answer to the settle still settles the approval', async () => {
  const relay = createMemoryRelay(), t = watched(relay, f => f.params && f.params.tag === 1103);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createSystemClock(), ...CRYPTO });
  link.on('error', () => {});
  const { uri, approval } = await link.connect();

  wallet(relay, uri, () => null);

  assert.deepEqual((await approval).accounts, [ADDR]);
});

test('an update that drops the session\'s chain moves it to another of the page\'s, and one with none of them is ignored', async () => {
  const { link, w } = await settled();
  const seen: unknown[] = []; link.on('chain', c => seen.push(c)); link.on('accounts', a => seen.push(a));

  w.send({ id: 61, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:8453:' + OTHER] } } } }, 1104);
  await until(() => seen.length === 2);
  w.send({ id: 62, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:10:' + ADDR] } } } }, 1104);
  await quiet();

  assert.deepEqual(seen, [[OTHER], 8453]);
  assert.deepEqual(link.session()!.chains, [8453]);
});

test('a stored session is shown only through the checks the wire has, and on one of the page\'s chains', async () => {
  const good = await settled(), rec = JSON.parse(good.store.get()!);
  good.link.close();
  const from = (session: unknown) => composeWalletLink(OPTS, { ...good.ports, store: createMemoryStore(JSON.stringify({ ...rec, session })) });

  const off = from({ ...rec.session, chain: 56, namespaces: { eip155: { accounts: ['eip155:56:' + ADDR] } } });
  const odd = from({ ...rec.session, namespaces: { eip155: { accounts: 'eip155:1:' + ADDR } } });
  const hostile = from({ ...rec.session, accounts: [7, ADDR], peer: { name: 'W', url: 'javascript:alert(1)', icons: ['javascript:x', 'https://w.example/i.png'], redirect: { native: 'javascript:x' } } });

  assert.equal(off.session(), null);
  assert.equal(odd.session(), null);
  assert.deepEqual(hostile.session()!.accounts, [ADDR]);
  assert.deepEqual(hostile.session()!.wallet, { name: 'W', icons: ['https://w.example/i.png'] });
  assert.equal(hostile.wake(), null);
});

test('a stored session dropped because the page\'s chains changed is ended with the wallet', async () => {
  const { link, ports, relay, w } = await settled();
  link.close();
  const later = composeWalletLink({ ...OPTS, chains: [10] }, ports);

  await later.resume();

  assert.equal(later.session(), null);
  await until(() => relay.published.some(p => p.topic === w.topic() && p.tag === 1112));
  later.close();
});

test('a pairing that expired while the page was away cannot be settled after it', async () => {
  const first = await settled({ hold: true }, createMemoryClock(AT));
  await quiet();
  first.link.close();
  const later = composeWalletLink(OPTS, { ...first.ports, clock: createMemoryClock(AT + 301000) });
  const seen: unknown[] = []; later.on('session', s => seen.push(s));

  await later.resume();
  first.w.settle(); await quiet();

  assert.equal(later.session(), null);
  assert.deepEqual(seen, []);
});

test('of two answers to a proposal that arrive together, the first stands', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const symKey = uri.split('symKey=')[1]!, pairing = uri.slice(3, 67), sent = JSON.parse(decrypt({ symKey, encoded: relay.published[0]!.message }));
  const a = generateKeyPair(), b = generateKeyPair(), peer = relay.peer();
  for (const kp of [a, b]) peer.publish(pairing, encrypt({ symKey, message: JSON.stringify({ id: sent.id, jsonrpc: '2.0', result: { relay: { protocol: 'irn' }, responderPublicKey: kp.publicKey } }) }), 1101);
  await quiet();

  const key = deriveSymKey(a.privateKey, sent.params.proposer.publicKey);
  peer.publish(sha(key), encrypt({ symKey: key, message: JSON.stringify({ id: 77, jsonrpc: '2.0', method: 'wc_sessionSettle', params: { expiry: 4_000_000_000, controller: { publicKey: a.publicKey, metadata: { name: 'A' } }, namespaces: { eip155: { accounts: ['eip155:1:' + ADDR] } } } }) }), 1102);

  assert.equal((await approval).wallet.name, 'A');
});

test('a socket that could not subscribe is closed, and the next try opens another', async () => {
  const good = await settled(); good.link.close();
  let refusing = true;
  const t = watched(good.relay, f => refusing && f.method === 'irn_batchSubscribe');
  const link = composeWalletLink(OPTS, { ...good.ports, transport: t.transport });

  await assert.rejects(link.resume(), /no/);
  refusing = false;
  await link.resume();

  assert.equal(t.socks.length, 2);
  assert.equal(t.socks[0]!.readyState, 3);
  assert.equal(await link.request({ method: 'personal_sign' }), '0xfeed');
});

test('starting a pairing ends a live session with its wallet, and says so', async () => {
  const { link, relay } = await settled();
  let gone = 0; link.on('disconnect', () => gone++);
  const before = relay.published.filter(m => m.tag === 1112).length;

  await link.connect();

  assert.equal(relay.published.filter(m => m.tag === 1112).length, before + 1);
  assert.equal(gone, 1);
});

test('a frame too long to be the protocol\'s is not read', async () => {
  const relay = createMemoryRelay(), t = watched(relay);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createSystemClock(), ...CRYPTO });
  const errors: Error[] = []; link.on('error', e => errors.push(e));
  await link.connect();

  t.socks[0]!.onmessage!({ data: '{'.repeat(2097153) } as MessageEvent);
  t.socks[0]!.onmessage!({ data: '{' } as MessageEvent);

  assert.equal(errors.length, 1);
});

test('what a wallet calls a code, a chain or a CAIP-10 chain id is kept only as a safe whole number', async () => {
  const { link, w } = await settled({ accounts: ['eip155:1:' + ADDR, 'eip155:8453:' + ADDR, 'eip155:1234567890123456:' + ADDR] }, undefined, () => ({ error: { code: 'x' as unknown as number, message: 'no' } }));
  const chains: number[] = []; link.on('chain', c => chains.push(c));

  const e = await link.request({ method: 'personal_sign' }).then(() => null, (x: Error & { code?: unknown }) => x);
  w.send(event(70, 'chainChanged', true), 1110); w.send(event(71, 'chainChanged', '0x2105'), 1110);
  await until(() => chains.length);

  assert.equal(e!.code, undefined);
  assert.deepEqual(link.session()!.chains, [1, 8453]);
  assert.deepEqual(chains, [8453]);
});

test('a session resumed again and again has one timer for its end', async () => {
  const mem = createMemoryClock(AT);
  let long = 0;
  const clock: Clock = { now: mem.now, after: (ms, f) => { if (ms > 3600000) long++; mem.after(ms, f); } };
  const { link } = await settled({}, clock);

  for (let i = 0; i < 3; i++) await link.resume();

  assert.equal(long, 1);
});

const THIRD = '0x' + 'ab'.repeat(20);
/** A sessionKey that waits for `gate`, or refuses the public key `refused`. */
function slowCrypto(gate: Promise<void> = Promise.resolve(), refused = '') {
  const real = CRYPTO.crypto;
  return { ...CRYPTO, crypto: { ...real, sessionKey: async (priv: string, pub: string) => { if (pub === refused) throw new Error('bad point'); await gate; return real.sessionKey(priv, pub); } } };
}

test('what the relay held is handed over after the socket opens, so a drop while handling it reconnects instead of waiting on itself', async () => {
  const first = await settled(); first.link.close();
  /* Held by the relay and handed over by the fetch, as a real relay does after a reconnect. */
  const key = JSON.parse(first.store.get()!).session.key, held = encrypt({ symKey: key, message: JSON.stringify(event(80, 'accountsChanged', ['eip155:1:' + OTHER])) });
  let dropped = false;
  const transport = (url: string) => {
    const sock = first.relay.transport(url), send = sock.send.bind(sock);
    let user: Socket['onmessage'] = null, fetch: unknown = null;
    sock.send = (d: string) => { const f = JSON.parse(d); if (f.method === 'irn_batchFetchMessages' && !dropped) fetch = f.id; send(d); };
    Object.defineProperty(sock, 'onmessage', { configurable: true, get: () => (e: MessageEvent) => {
      const f = JSON.parse(e.data);
      if (fetch === null || f.id !== fetch) return user!(e);
      fetch = null; dropped = true;
      user!({ data: JSON.stringify({ ...f, result: { messages: [{ topic: first.w.topic(), message: held }] } }) } as MessageEvent);
      sock.close();
    }, set: f => { user = f; } });
    return sock;
  };
  const link = composeWalletLink(OPTS, { ...first.ports, transport });

  await link.resume();

  assert.ok(dropped);
  assert.deepEqual(link.session()!.accounts, [OTHER]);
  assert.equal(await link.request({ method: 'personal_sign' }), '0xfeed');
});

test('a request whose publish fails after the relay took it still delivers the wallet\'s answer as result', async () => {
  const relay = createMemoryRelay();
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    /* The relay is given the message, but the page is told it failed, as when the ack is lost. */
    sock.send = (d: string) => { const f = JSON.parse(d); if (f.params && f.params.tag === 1108) sock.onmessage!({ data: JSON.stringify({ id: f.id, jsonrpc: '2.0', error: { message: 'no ack' } }) } as MessageEvent); send(d); };
    return sock;
  };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport, clock: createSystemClock(), ...CRYPTO });
  const results: { id: number }[] = []; link.on('result', r => results.push(r));
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;

  const asked = link.request({ method: 'eth_sendTransaction', params: [{}] });
  await assert.rejects(asked, /no ack/);
  await until(() => w.seen.length);
  w.send({ id: asked.id, jsonrpc: '2.0', result: '0xhash' }, 1109);

  await until(() => results.length);
  assert.deepEqual(results, [{ id: asked.id, method: 'eth_sendTransaction', result: '0xhash', error: null }]);
});

test('a pairing replaced while its answer\'s key was worked out does not become the session', async () => {
  let open!: () => void;
  const gate = new Promise<void>(r => { open = r; }), relay = createMemoryRelay();
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: relay.transport, clock: createSystemClock(), ...slowCrypto(gate) });
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await quiet();

  const next = await link.connect();
  open(); await quiet();

  await assert.rejects(approval, /a new pairing was started/);
  assert.equal(link.session(), null);
  assert.ok(next.uri !== uri);
});

test('a pairing past its expiry is not answered, even with no timer to say so', async () => {
  const first = setup(createMemoryClock(AT));
  const { uri } = await first.link.connect(); first.link.close();
  const clock = createMemoryClock(AT + 200000), later = composeWalletLink(OPTS, { ...first.ports, clock });
  await later.resume();
  clock.advance(101000);

  wallet(first.relay, uri, () => null);
  await quiet();

  assert.equal(later.session(), null);
});

test('a settle that arrives after its pairing expired is refused as expired', async () => {
  const clock = createMemoryClock(AT);
  const { link, w, approval } = await settled({ hold: true }, clock);
  await quiet();
  const errors: Error[] = []; link.on('error', e => errors.push(e));
  approval.catch(() => {});
  /* No timer reaches this pairing: the clock moves with nothing due, as in a throttled tab. */
  (clock as unknown as { now: () => number }).now = () => AT + 301000;

  w.settle(); await quiet();

  assert.equal(link.session(), null);
  assert.match(String(errors[0] || (await approval.catch(e => e))), /the pairing expired/);
});

test('an update or event older than the last one applied is not applied', async () => {
  const { link, w } = await settled();
  const seen: unknown[] = []; link.on('accounts', a => seen.push(a));

  w.send({ id: 90, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:1:' + OTHER] } } } }, 1104);
  await until(() => seen.length);
  w.send(event(80, 'accountsChanged', ['eip155:1:' + ADDR]), 1110);
  await quiet();

  assert.deepEqual(seen, [[OTHER]]);
  assert.deepEqual(link.session()!.accounts, [OTHER]);
});

test('an older event of one kind is still applied after a newer one of another', async () => {
  const { link, w } = await settled();
  const seen: unknown[] = []; link.on('accounts', a => seen.push(a)); link.on('chain', c => seen.push(c));

  w.send(event(90, 'accountsChanged', ['eip155:1:' + OTHER]), 1110);
  await until(() => seen.length);
  w.send(event(80, 'chainChanged', 8453), 1110);
  await until(() => seen.length >= 2);

  /* The list came after the move, so the move does not drop it. */
  assert.deepEqual(seen, [[OTHER], 8453]);
  assert.deepEqual(link.session()!.accounts, [OTHER]);
});

test('two tabs on one record asking in the same millisecond, from different starts, give their requests different ids', async () => {
  const relay = createMemoryRelay(), store = createMemoryStore(), clock = createMemoryClock(1_800_000_000_000);
  const tab = (b: number) => composeWalletLink(OPTS, { store, transport: relay.transport, clock, crypto: CRYPTO.crypto, random: (n: number) => new Uint8Array(n).fill(b) });
  const first = tab(1), { uri, approval } = await first.connect(), w = wallet(relay, uri, () => null); await approval; first.close();
  const one = tab(1), two = tab(7); await one.resume(); await two.resume();

  one.request({ method: 'personal_sign' }).catch(() => {}); two.request({ method: 'personal_sign' }).catch(() => {});
  await until(() => w.ids.length === 2);

  assert.notEqual(w.ids[0], w.ids[1]);
  one.close(); two.close();
});

test('a request whose socket drops as the opening ends is refused in words', async () => {
  const relay = createMemoryRelay(), store = createMemoryStore();
  const first = composeWalletLink(OPTS, { store, transport: relay.transport, clock: createSystemClock(), ...CRYPTO });
  const { uri, approval } = await first.connect(), w = wallet(relay, uri, () => null); await approval; first.close();
  w.send({ id: 5, jsonrpc: '2.0', method: 'wc_sessionPing', params: {} }, 1114);
  const ping = relay.published.at(-1)!;
  /* The relay hands the ping over in the fetch, and the socket drops as its answer goes out. */
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock), close = sock.close.bind(sock);
    sock.close = () => { close(); if (sock.onclose) sock.onclose({ reason: '' }); };
    sock.send = (d: string) => {
      const f = JSON.parse(d);
      if (f.method === 'irn_batchFetchMessages') return void queueMicrotask(() => sock.onmessage!({ data: JSON.stringify({ id: f.id, jsonrpc: '2.0', result: { messages: [{ topic: ping.topic, message: ping.message }] } }) }));
      send(d); if (f.method === 'irn_publish' && f.params.tag === 1115) sock.close();
    };
    return sock;
  };
  const link = composeWalletLink(OPTS, { store, transport, clock: createSystemClock(), ...CRYPTO });

  const asked = link.request({ method: 'personal_sign' });

  await assert.rejects(asked, /the relay is not connected/);
  link.close();
});

test('a newer message that changes nothing does not cancel an older one', async () => {
  const { link, w } = await settled();
  const seen: unknown[] = []; link.on('accounts', a => seen.push(a)); link.on('chain', c => seen.push(c));

  w.send(event(90, 'accountsChanged', ['eip155:137:' + ADDR]), 1110);
  w.send(event(91, 'chainChanged', 999), 1110);
  await quiet();
  w.send({ id: 80, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:1:' + OTHER, 'eip155:8453:' + OTHER] } } } }, 1104);
  await until(() => seen.length);
  w.send(event(81, 'chainChanged', 8453), 1110);
  await until(() => seen.length >= 2);

  assert.deepEqual(seen, [[OTHER], 8453]);
  assert.equal(link.session()!.chain, 8453);
});

test('a wallet\'s move drops the list it gave before it', async () => {
  const { link, w } = await settled();
  const seen: unknown[] = []; link.on('accounts', a => seen.push(a)); link.on('chain', c => seen.push(c));

  w.send(event(80, 'accountsChanged', ['eip155:1:' + OTHER]), 1110);
  await until(() => seen.length);
  w.send(event(90, 'chainChanged', 8453), 1110);
  await until(() => seen.length === 3);

  assert.deepEqual(seen, [[OTHER], 8453, [ADDR]]);
});

test('a session shows the accounts on its own chain first, and none on a chain the page did not give', async () => {
  const { session } = await settled({ accounts: ['eip155:8453:' + OTHER, 'eip155:10:' + THIRD, 'eip155:1:' + ADDR] });

  assert.equal(session!.chain, 1);
  assert.deepEqual(session!.accounts, [ADDR, OTHER]);
});

test('a settle that expires this very second is refused', async () => {
  const { approval } = await settled({ expiry: AT / 1000 }, createMemoryClock(AT));

  await assert.rejects(approval, /no account on this page/);
});

test('a store that refuses the settled record still settles the approval', async () => {
  const relay = createMemoryRelay(), inner = createMemoryStore();
  const store = { get: inner.get, set: (v: string) => { if (JSON.parse(v).session?.settled) throw new Error('full'); inner.set(v); } };
  const link = composeWalletLink(OPTS, { store, transport: relay.transport, clock: createSystemClock(), ...CRYPTO });
  link.on('error', () => {});
  const { uri, approval } = await link.connect();

  wallet(relay, uri, () => null);

  assert.deepEqual((await approval).accounts, [ADDR]);
  await until(() => relay.published.some(m => m.tag === 1103));
});

test('a stored session never runs past a week from now', async () => {
  const good = await settled({}, createMemoryClock(AT)), rec = JSON.parse(good.store.get()!);
  good.link.close();

  const link = composeWalletLink(OPTS, { ...good.ports, store: createMemoryStore(JSON.stringify({ ...rec, session: { ...rec.session, expiry: AT / 1000 + 30 * 86400 } })) });

  assert.equal(link.session()!.expiry, AT / 1000 + 7 * 86400);
});

test('an answer whose key the agreement refuses is no answer, and the wallet\'s real one is taken', async () => {
  const relay = createMemoryRelay(), refused = 'cd'.repeat(32);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: relay.transport, clock: createSystemClock(), ...slowCrypto(undefined, refused) });
  link.on('error', () => {});
  const { uri, approval } = await link.connect();
  const symKey = uri.split('symKey=')[1]!, sent = JSON.parse(decrypt({ symKey, encoded: relay.published[0]!.message }));
  relay.peer().publish(uri.slice(3, 67), encrypt({ symKey, message: JSON.stringify({ id: sent.id, jsonrpc: '2.0', result: { responderPublicKey: refused } }) }), 1101);
  await quiet();

  wallet(relay, uri, () => null);

  assert.deepEqual((await approval).accounts, [ADDR]);
});

test('a pairing overtaken by another before it was offered says so', async () => {
  const relay = createMemoryRelay();
  let release!: () => void, held = false;
  const gate = new Promise<void>(r => { release = r; });
  /* The first offer is held at the relay until the second pairing is made, so the order is fixed (#89). */
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { if (!held && JSON.parse(d).method === 'irn_publish') { held = true; void gate.then(() => send(d)); return; } send(d); };
    return sock;
  };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport, clock: createSystemClock(), ...CRYPTO });
  const one = link.connect();
  while (!held) await new Promise(r => setTimeout(r, 1));

  const two = await link.connect().finally(release);
  const [first, second] = await Promise.allSettled([one, Promise.resolve(two)]);

  assert.equal(first.status, 'rejected');
  assert.match(String((first as PromiseRejectedResult).reason), /a new pairing was started/);
  assert.equal(second.status, 'fulfilled');
});

test('disconnecting with only a pairing on offer closes the socket', async () => {
  const relay = createMemoryRelay(), t = watched(relay);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createMemoryClock(AT), ...CRYPTO });
  await link.connect();

  await link.disconnect();

  assert.deepEqual(t.socks.map(x => x.readyState), [3]);
});

test('a proposal the relay refuses closes the socket it opened', async () => {
  const relay = createMemoryRelay(), t = watched(relay, f => f.params?.tag === 1100);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createMemoryClock(AT), ...CRYPTO });

  await assert.rejects(link.connect(), /no/);

  await until(() => t.socks.every(x => x.readyState === 3));
  assert.equal(link.pairing(), null);
});

test('a live session with nothing waiting is reconnected after a drop', async () => {
  const relay = createMemoryRelay(), t = watched(relay), clock = createMemoryClock(AT);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock, ...CRYPTO });
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await approval;

  t.socks[0]!.close(); await quiet();
  clock.advance(1000); await quiet();

  assert.equal(t.socks.length, 2);
  assert.equal(t.socks[1]!.readyState, 1);
});

test('an icon or a link with no host of its own is refused', () => {
  const urls = ['https:/logout', 'https:logout', 'https:///x', 'https://u@evil.example/i.png', 'https://?x', 'https://a.example/i.png', 'https://a.example', 'data:image/png;base64,AA'];

  const kept = urls.filter(safeIcon);

  assert.deepEqual(kept, ['https://a.example/i.png', 'https://a.example', 'data:image/png;base64,AA']);
});

test('a redirect whose host hides behind a name is not offered', async () => {
  const { link } = await settled({ metadata: { name: 'W', redirect: { universal: 'https://metamask.io@evil.example/' } } });

  const to = link.wake();

  assert.equal(to, null);
});

test('a disconnect the relay is slow to take does not end the session that replaced it', async () => {
  const relay = createMemoryRelay(), held: (() => void)[] = [];
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { if (JSON.parse(d).params?.tag === 1112) held.push(() => send(d)); else send(d); };
    return sock;
  };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport, clock: createSystemClock(), ...CRYPTO });
  const first = await link.connect(); wallet(relay, first.uri, () => null); await first.approval;
  const ended = link.disconnect(); await quiet();
  const next = await link.connect(); wallet(relay, next.uri, () => null); await next.approval;

  held.splice(0).forEach(f => f()); await ended;

  assert.ok(link.session());
});

test('a store that refuses every write loses no answer and no event', async () => {
  const relay = createMemoryRelay(), inner = createMemoryStore(); let full = false;
  const store = { get: inner.get, set: (v: string) => { if (full) throw new Error('full'); inner.set(v); } };
  const link = composeWalletLink(OPTS, { store, transport: relay.transport, clock: createSystemClock(), ...CRYPTO });
  const errors: Error[] = [], chains: number[] = []; link.on('error', e => errors.push(e)); link.on('chain', c => chains.push(c));
  const { uri, approval } = await link.connect(); const w = wallet(relay, uri, () => ({ result: '0xfeed' })); await approval;
  full = true;

  const answer = await link.request({ method: 'eth_sendTransaction' });
  w.send(event(90, 'chainChanged', 8453), 1110); await until(() => chains.length);

  assert.equal(answer, '0xfeed');
  assert.deepEqual(chains, [8453]);
  assert.ok(errors.length);
});

test('a store that cannot be read is an empty one', async () => {
  const store = { get: () => { throw new Error('blocked'); }, set: () => {} };

  const link = composeWalletLink(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), ...CRYPTO });

  assert.equal(link.session(), null);
});

test('a request the wallet sends again is answered again and acted on once', async () => {
  const { link, relay, w } = await settled();
  const seen: unknown[] = []; link.on('accounts', a => seen.push(a));
  const acks = () => relay.published.filter(m => m.tag === 1111).length, before = acks();

  w.send(event(95, 'accountsChanged', ['eip155:1:' + OTHER]), 1110); await until(() => acks() === before + 1);
  w.send(event(95, 'accountsChanged', ['eip155:1:' + OTHER]), 1110); await until(() => acks() === before + 2);

  assert.equal(seen.length, 1);
});

test('a stored relay key or open-request list of the wrong shape is not believed', async () => {
  for (const rec of [{ rk: { pub: 'x', priv: 'y' }, pending: null, session: null, reqs: {} }, { rk: null, pending: null, session: null, reqs: ['personal_sign'] }]) {
    const store = createMemoryStore(JSON.stringify(rec));
    const link = composeWalletLink(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), ...CRYPTO });

    await link.connect();

    const now = JSON.parse(store.get()!);
    assert.notEqual(now.rk.pub, 'x'); assert.ok(!Array.isArray(now.reqs));
  }
});

test('an update that moves the chain has moved it before the accounts are announced', async () => {
  const { link, w } = await settled();
  const at: number[] = []; link.on('accounts', () => at.push(link.session()!.chain));

  w.send({ id: 96, jsonrpc: '2.0', method: 'wc_sessionUpdate', params: { namespaces: { eip155: { accounts: ['eip155:8453:' + OTHER] } } } }, 1104);
  await until(() => at.length);

  assert.deepEqual(at, [8453]);
});

test('a switch that puts another account first announces it', async () => {
  const { link } = await settled({ accounts: ['eip155:1:' + ADDR, 'eip155:8453:' + OTHER] });
  const seen: string[] = []; link.on('chain', () => seen.push('chain')); link.on('accounts', a => seen.push(a[0]!));

  await link.switch(8453);

  assert.deepEqual(seen, ['chain', OTHER]);
});

test('a corrupted copy of a message does not keep the genuine one out', async () => {
  const { link, relay, store, w } = await settled();
  const key = JSON.parse(store.get()!).session.key, text = encrypt({ symKey: key, message: JSON.stringify(event(97, 'accountsChanged', ['eip155:1:' + OTHER])) });
  const mid = text.length >> 1, bent = text.slice(0, mid) + (text[mid] === 'A' ? 'B' : 'A') + text.slice(mid + 1);
  link.on('error', () => {});

  relay.peer().publish(w.topic(), bent, 1110); await quiet();
  relay.peer().publish(w.topic(), text, 1110);

  await until(() => link.session()!.accounts[0] === OTHER);
});

test('a relay that cannot be reached when a session resumes is tried again', async () => {
  const good = await settled({}, createMemoryClock(AT)), rec = good.store.get(); good.link.close();
  const clock = createMemoryClock(AT); let n = 0;
  const transport = (url: string) => {
    if (n++) return good.relay.transport(url);
    const dead = { readyState: 3, send() {}, close() {}, onopen: null, onmessage: null, onerror: null, onclose: null } as Socket;
    queueMicrotask(() => dead.onclose!({})); return dead;
  };
  const link = composeWalletLink(OPTS, { ...good.ports, clock, transport, store: createMemoryStore(rec) });
  await link.resume().catch(() => {});

  clock.advance(1000); await quiet();

  assert.equal(n, 2);
});

test('a pairing whose offer failed is withdrawn, not kept open', async () => {
  const clock = createMemoryClock(AT); let n = 0;
  const transport = () => { n++; const dead = { readyState: 3, send() {}, close() {}, onopen: null, onmessage: null, onerror: null, onclose: null } as Socket; queueMicrotask(() => dead.onclose!({})); return dead; };
  const store = createMemoryStore(), link = composeWalletLink(OPTS, { store, transport, clock, ...CRYPTO });
  await assert.rejects(link.connect());

  clock.advance(1000); await quiet();

  assert.equal(JSON.parse(store.get()!).pending, null);
  assert.equal(n, 1);
});

test('a client closed while its socket opens keeps no socket, and opens none after', async () => {
  const good = await settled(), rec = good.store.get(); good.link.close();
  const t = watched(good.relay);
  const link = composeWalletLink(OPTS, { ...good.ports, transport: t.transport, store: createMemoryStore(rec) });

  const resumed = link.resume(); link.close(); await resumed.catch(() => {}); await quiet();
  await link.resume().catch(() => {}); await quiet();

  assert.ok(t.socks.every(s => s.readyState !== 1));
});

test('a stored pairing is good for five minutes from load at most', async () => {
  const first = setup(createMemoryClock(AT)); await first.link.connect(); first.link.close();
  const rec = JSON.parse(first.store.get()!); rec.pending.expiry = AT / 1000 + 86400;

  const link = composeWalletLink(OPTS, { ...first.ports, store: createMemoryStore(JSON.stringify(rec)) });

  assert.match(link.pairing()!, new RegExp('expiryTimestamp=' + (AT / 1000 + 300) + '&'));
});

test('a chain that is not a number the page has is refused, not taken as the default', async () => {
  const { link } = await settled();

  for (const chain of [NaN, 0]) await assert.rejects(link.request({ method: 'personal_sign', chain }), /has not approved chain/);
});

test('a stored session whose accounts are all junk shows its namespaces\' accounts', async () => {
  const good = await settled(), rec = JSON.parse(good.store.get()!); good.link.close();
  rec.session.accounts = ['junk'];

  const link = composeWalletLink(OPTS, { ...good.ports, store: createMemoryStore(JSON.stringify(rec)) });

  assert.deepEqual(link.session()!.accounts, [ADDR]);
});

test('a relay error shaped to throw still settles its call', async () => {
  const relay = createMemoryRelay(), socks: (Socket & { held: any[] })[] = [];
  const transport = (url: string) => {
    const sock = relay.transport(url) as Socket & { held: any[] }, send = sock.send.bind(sock);
    sock.held = []; sock.send = (d: string) => { const f = JSON.parse(d); if (f.method === 'irn_subscribe') sock.held.push(f); else send(d); };
    socks.push(sock); return sock;
  };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport, clock: createSystemClock(), ...CRYPTO });
  const opened = link.connect();
  await until(() => socks[0] && socks[0].held.length);

  socks[0]!.onmessage!({ data: JSON.stringify({ id: socks[0]!.held[0].id, jsonrpc: '2.0', error: { message: { toString: null, valueOf: null } } }) });

  await assert.rejects(opened, /relay error/);
});

test('a disconnect forgets the session before the relay has taken the delete', async () => {
  const relay = createMemoryRelay(), held: (() => void)[] = [], store = createMemoryStore();
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { if (JSON.parse(d).params?.tag === 1112) held.push(() => send(d)); else send(d); };
    return sock;
  };
  const link = composeWalletLink(OPTS, { store, transport, clock: createSystemClock(), ...CRYPTO });
  const { uri, approval } = await link.connect(); wallet(relay, uri, () => null); await approval;

  const ended = link.disconnect(); await quiet();

  assert.equal(JSON.parse(store.get()!).session, null);
  assert.equal(link.session(), null);
  held.splice(0).forEach(f => f()); await ended;
});

test('a disconnect made while the relay is unreachable reaches the wallet once it is back, after a reload', async () => {
  const relay = createMemoryRelay(), store = createMemoryStore();
  let down = false;
  const ports = { store, clock: createSystemClock(), ...CRYPTO, transport: (url: string) => { if (down) throw new Error('down'); return relay.transport(url); } };
  const link = composeWalletLink(OPTS, ports);
  const { uri, approval } = await link.connect(); const w = wallet(relay, uri, () => null); await approval;
  down = true; relay.drop(); await quiet();

  await link.disconnect();
  const owed = JSON.parse(store.get()!).byes;
  link.close(); down = false;
  await composeWalletLink(OPTS, ports).resume();
  await until(() => relay.published.some(p => p.topic === w.topic() && p.tag === 1112));

  assert.equal(owed.length, 1); assert.equal(owed[0].topic, w.topic());
  await until(() => JSON.parse(store.get()!).byes.length === 0);
});

test('an owed delete the relay never answers stands in the way of no later connect', async () => {
  const relay = createMemoryRelay(), store = createMemoryStore();
  let down = false, owed = '';
  const transport = (url: string) => {
    if (down) throw new Error('down');
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { const f = JSON.parse(d); if (!(f.method === 'irn_publish' && f.params.topic === owed)) send(d); };
    return sock;
  };
  const ports = { store, clock: createSystemClock(), ...CRYPTO, transport };
  const link = composeWalletLink({ ...OPTS, relayMs: 300 }, ports);
  const { uri, approval } = await link.connect(); const w = wallet(relay, uri, () => null); await approval;
  owed = w.topic(); down = true; relay.drop(); await quiet();
  await link.disconnect(); link.close(); down = false;

  for (let i = 0; i < 3; i++) {
    const next = composeWalletLink({ ...OPTS, relayMs: 300 }, ports);
    assert.match((await next.connect()).uri, /^wc:/);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(JSON.parse(store.get()!).byes.length, 1);
    next.close();
  }
});

test('an owed delete the relay never takes does not hold back the one after it', async () => {
  const relay = createMemoryRelay(), [a, b] = ['a', 'b'].map(c => c.repeat(64)) as [string, string];
  const store = createMemoryStore(JSON.stringify({ rk: null, pending: null, session: null, reqs: {}, byes: [{ topic: a, key: 'c'.repeat(64), expiry: 4_000_000_000 }, { topic: b, key: 'd'.repeat(64), expiry: 4_000_000_000 }] }));
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { const f = JSON.parse(d); if (!(f.method === 'irn_publish' && f.params.topic === a)) send(d); };
    return sock;
  };
  const link = composeWalletLink({ ...OPTS, relayMs: 300 }, { store, transport, clock: createSystemClock(), ...CRYPTO });

  await link.resume();

  await until(() => relay.published.some(p => p.topic === b && p.tag === 1112));
  await until(() => JSON.parse(store.get()!).byes.map((x: { topic: string }) => x.topic).join() === a);
});

test('a delete owed while a round of owed deletes is under way is sent in that round', async () => {
  const relay = createMemoryRelay(), a = 'a'.repeat(64);
  const store = createMemoryStore(JSON.stringify({ rk: null, pending: null, session: null, reqs: {}, byes: [{ topic: a, key: 'c'.repeat(64), expiry: 4_000_000_000 }] }));
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { const f = JSON.parse(d); if (!(f.method === 'irn_publish' && f.params.topic === a)) send(d); };
    return sock;
  };
  const link = composeWalletLink({ ...OPTS, relayMs: 300 }, { store, transport, clock: createSystemClock(), ...CRYPTO });
  await link.resume();
  const { uri, approval } = await link.connect(); const w = wallet(relay, uri, () => null); await approval;

  await link.disconnect();

  await until(() => relay.published.some(p => p.topic === w.topic() && p.tag === 1112));
  await until(() => JSON.parse(store.get()!).byes.map((x: { topic: string }) => x.topic).join() === a);
});

test('a settle refused for its chains still sends its delete before the socket closes', async () => {
  const { link, relay, store, w } = await settled({ accounts: ['eip155:999:' + ADDR] });

  await until(() => relay.published.some(p => p.topic === w.topic() && p.tag === 1112));

  assert.equal(link.session(), null);
  await until(() => JSON.parse(store.get()!).byes.length === 0);
});

test('a wallet\'s delete with an id older than every kept one is still applied', async () => {
  const { link, w } = await settled();
  for (let i = 0; i < 50; i++) w.send({ id: 1000 + i, jsonrpc: '2.0', method: 'wc_sessionPing', params: {} }, 1114);
  await quiet();

  w.send({ id: 5, jsonrpc: '2.0', method: 'wc_sessionDelete', params: { code: 6000, message: 'bye' } }, 1112);

  await until(() => link.session() === null);
});

test('a wallet\'s delete is applied before the relay has taken the answer', async () => {
  const relay = createMemoryRelay(), held: (() => void)[] = [];
  const transport = (url: string) => {
    const sock = relay.transport(url), send = sock.send.bind(sock);
    sock.send = (d: string) => { if (JSON.parse(d).params?.tag === 1113) held.push(() => send(d)); else send(d); };
    return sock;
  };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport, clock: createSystemClock(), ...CRYPTO });
  const { uri, approval } = await link.connect(); const w = wallet(relay, uri, () => null); await approval;
  const seen: string[] = []; link.on('disconnect', () => seen.push('disconnect'));

  w.send({ id: 98, jsonrpc: '2.0', method: 'wc_sessionDelete', params: { code: 6000, message: 'bye' } }, 1112);
  await until(() => held.length);

  assert.deepEqual(seen, ['disconnect']);
  held.splice(0).forEach(f => f());
});

test('one early request whose answer fails does not lose the ones behind it', async () => {
  const relay = createMemoryRelay(), t = watched(relay, f => f.params?.tag === 1115);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createSystemClock(), ...CRYPTO });
  link.on('error', () => {});
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null, { hold: true });
  await until(() => w.topic());
  const seen: unknown[] = []; link.on('accounts', a => seen.push(a));
  w.send({ id: 50, jsonrpc: '2.0', method: 'wc_sessionPing', params: {} }, 1114);
  w.send(event(51, 'accountsChanged', ['eip155:1:' + OTHER]), 1110);
  await quiet();

  w.settle(); await approval;

  await until(() => seen.length);
  assert.deepEqual(seen, [[OTHER]]);
});

test('a session that expired while the page slept ends with a disconnect at the resume', async () => {
  const good = await settled({ expiry: Math.floor(AT / 1000) + 3600 }, createMemoryClock(AT)), rec = good.store.get(); good.link.close();
  const link = composeWalletLink(OPTS, { ...good.ports, clock: createMemoryClock(AT + 7200000), store: createMemoryStore(rec) });
  const seen: string[] = []; link.on('disconnect', () => seen.push('disconnect'));

  await link.resume();

  assert.deepEqual(seen, ['disconnect']);
});

test('a stored relay key that cannot sign is replaced', async () => {
  const store = createMemoryStore(JSON.stringify({ rk: { pub: 'A'.repeat(44), priv: 'A'.repeat(64) }, pending: null, session: null, reqs: {} }));
  const link = composeWalletLink(OPTS, { store, transport: createMemoryRelay().transport, clock: createSystemClock(), ...CRYPTO });

  await link.connect();

  assert.notEqual(JSON.parse(store.get()!).rk.priv, 'A'.repeat(64));
});

test('a stored record whose request ids are not ids, or past fifty, is not believed', async () => {
  const good = await settled(), rec = JSON.parse(good.store.get()!); good.link.close();
  const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [String(1000 + i), 'personal_sign']));
  for (const reqs of [{ abc: 'personal_sign' }, { '0': 'personal_sign' }, many]) {
    const link = composeWalletLink(OPTS, { ...good.ports, store: createMemoryStore(JSON.stringify({ ...rec, reqs })) });

    assert.equal(link.session(), null);
  }
});

test('a fetch of held messages that fails opens another socket', async () => {
  const good = await settled({}, createMemoryClock(AT)), rec = good.store.get(); good.link.close();
  const clock = createMemoryClock(AT), t = watched(good.relay, f => f.method === 'irn_batchFetchMessages' && t.socks.length === 1);
  const link = composeWalletLink(OPTS, { ...good.ports, clock, transport: t.transport, store: createMemoryStore(rec) });

  await link.resume().catch(() => {});
  clock.advance(1000); await quiet();

  assert.equal(t.socks.length, 2);
});

test('an answer longer than any earlier cap is still delivered to its waiter', async () => {
  const big = '0x' + 'ab'.repeat(200000);
  const { link } = await settled({}, undefined, () => ({ result: big }));

  const got = await link.request({ method: 'eth_call' });

  assert.equal(got, big);
});

test('an account the wallet names on a chain the page never asked for is not shown', async () => {
  const { link, w } = await settled({ accounts: ['eip155:1:' + ADDR, 'eip155:11155111:' + OTHER] });
  const seen: string[][] = []; link.on('accounts', a => seen.push(a));

  w.send(event(99, 'accountsChanged', ['eip155:11155111:' + OTHER]), 1110); await quiet();
  w.send(event(100, 'accountsChanged', ['eip155:1:' + OTHER]), 1110); await until(() => seen.length);

  assert.deepEqual(seen, [[OTHER]]);
});

test('after a switch the accounts are the new chain\'s, not the list an event gave for the old one', async () => {
  const { link, w } = await settled({ accounts: ['eip155:1:' + ADDR, 'eip155:8453:' + ADDR] });
  w.send(event(101, 'accountsChanged', ['eip155:1:' + OTHER]), 1110); await until(() => link.session()!.accounts[0] === OTHER);

  await link.switch(8453);

  assert.deepEqual(link.session()!.accounts, [ADDR]);
});

test('a chainChanged the wallet sent before the page switched does not undo the switch', async () => {
  const { link, w } = await settled();
  w.send(event(200, 'accountsChanged', ['eip155:1:' + ADDR]), 1110); await quiet();
  await link.switch(8453);

  w.send(event(150, 'chainChanged', 1), 1110); await quiet();

  assert.equal(link.session()!.chain, 8453);
});

test('a closed client writes nothing to the record', async () => {
  const { link, store } = await settled();
  link.close();
  /* A newer client on the same store has written since. */
  store.set(JSON.stringify({ rk: null, pending: null, session: null, reqs: {} }));
  const before = store.get();

  await link.resume().catch(() => {});

  assert.equal(store.get(), before);
});

test('a pairing the wallet has answered is no longer offered', async () => {
  const { link, store } = await settled({ hold: true });
  await until(() => JSON.parse(store.get()!).pending?.session);

  const offered = link.pairing();

  assert.equal(offered, null);
});

test('a disconnect with nothing left to wait for closes the socket', async () => {
  const relay = createMemoryRelay(), t = watched(relay);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createSystemClock(), ...CRYPTO });
  const { uri, approval } = await link.connect(); wallet(relay, uri, () => null); await approval;

  await link.disconnect(); await quiet();

  assert.ok(t.socks.every(s => s.readyState !== 1));
});

test('the session handed to the page is a copy', async () => {
  const { link } = await settled();

  const s = link.session()!; s.accounts.push(OTHER); (s.wallet as { name?: string }).name = 'x';

  assert.deepEqual(link.session()!.accounts, [ADDR]);
  assert.notEqual(link.session()!.wallet.name, 'x');
});

test('a pairing that lapsed while the timers slept is rejected by the resume', async () => {
  let t = AT;
  const relay = createMemoryRelay(), clock: Clock = { now: () => t, after: () => {} };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: relay.transport, clock, ...CRYPTO });
  link.on('error', () => {});
  const { approval } = await link.connect();
  t += 301000;

  await link.resume();

  await assert.rejects(Promise.race([approval, quiet().then(() => 'still waiting')]), /the pairing expired/);
});

test('a bare account is taken only when the event names the session\'s chain', async () => {
  const { link, w } = await settled();
  await link.switch(8453);
  const seen: string[][] = []; link.on('accounts', a => seen.push(a));

  w.send(event(900, 'accountsChanged', [OTHER]), 1110);
  w.send({ ...event(901, 'accountsChanged', [THIRD]), params: { event: { name: 'accountsChanged', data: [THIRD] }, chainId: 'eip155:8453' } }, 1110);
  await until(() => seen.length);
  await quiet();

  assert.deepEqual(seen, [[THIRD]]);
});

test('a session lists only the page\'s chains, and hands out copies of its accounts', async () => {
  const { link, w } = await settled({ accounts: ['eip155:1:' + ADDR, 'eip155:10:' + THIRD] });
  const seen: string[][] = []; link.on('accounts', a => { a.push('changed'); seen.push(a); });

  w.send(event(910, 'accountsChanged', ['eip155:1:' + OTHER]), 1110);
  await until(() => seen.length);

  assert.deepEqual(link.session()!.chains, [1]);
  assert.deepEqual(link.session()!.accounts, [OTHER]);
});

test('the socket closes once the wallet ends the session', async () => {
  const relay = createMemoryRelay(), t = watched(relay);
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createSystemClock(), ...CRYPTO });
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;

  w.send({ id: 950, jsonrpc: '2.0', method: 'wc_sessionDelete', params: { code: 6000, message: 'bye' } }, 1112);
  await until(() => link.session() === null);
  await quiet();

  assert.deepEqual(t.socks.map(x => x.readyState), [3]);
});

test('a disconnect while the keys are made withdraws the pairing before it is offered', async () => {
  let release!: () => void;
  const gate = new Promise<void>(r => { release = r; }), relay = createMemoryRelay(), real = CRYPTO.crypto;
  const crypto = { ...real, agreementKey: async () => { await gate; return real.agreementKey(); } };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: relay.transport, clock: createSystemClock(), ...CRYPTO, crypto });
  const c = link.connect(); c.catch(() => {});

  await link.disconnect(); release();

  await assert.rejects(c, /withdrawn/);
  assert.equal(link.pairing(), null);
  assert.deepEqual(relay.published, []);
});

test('a request that cannot be sent is refused at once and not counted as waiting', async () => {
  const { link } = await settled();

  const r = link.request({ method: 'personal_sign', params: [1n] });

  await assert.rejects(r);
  assert.equal(link.asking(), 0);
});

test('a request sends its params as they were when it was made', async () => {
  const { link, w } = await settled();
  const params = ['0xabc', ADDR];

  const r = link.request({ method: 'personal_sign', params }); params[0] = '0xdef';
  await r;

  assert.deepEqual(w.params, [['0xabc', ADDR]]);
});

test('an account the wallet names on another of the page\'s chains is not taken as this chain\'s', async () => {
  const { link, w } = await settled({ accounts: ['eip155:1:' + ADDR, 'eip155:8453:' + OTHER] });
  const seen: string[][] = []; link.on('accounts', a => seen.push(a));

  w.send(event(920, 'accountsChanged', ['eip155:8453:' + OTHER]), 1110);
  await link.request({ method: 'personal_sign', params: [] });

  assert.deepEqual(seen, []);
  assert.equal(link.session()!.accounts[0], ADDR);
});

test('the socket closes after a pairing the wallet refused or settled on no page chain', async () => {
  for (const how of ['refused', 'off-page']) {
    const relay = createMemoryRelay(), t = watched(relay);
    const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock: createSystemClock(), ...CRYPTO });
    link.on('error', () => {});
    const { uri, approval } = await link.connect();
    if (how === 'off-page') wallet(relay, uri, () => null, { accounts: ['eip155:137:' + ADDR] });
    else {
      const symKey = uri.split('symKey=')[1]!, sent = JSON.parse(decrypt({ symKey, encoded: relay.published[0]!.message }));
      relay.peer().publish(uri.slice(3, 67), encrypt({ symKey, message: JSON.stringify({ id: sent.id, jsonrpc: '2.0', error: { code: 5000, message: 'User rejected.' } }) }), 1101);
    }

    await assert.rejects(approval);
    await quiet();

    assert.deepEqual(t.socks.map(x => x.readyState), [3], how);
  }
});

test('a request the page was told had failed is not sent when the relay comes back', async () => {
  let stall: Promise<void> | null = null, release!: () => void;
  const relay = createMemoryRelay(), t = watched(relay), clock = createMemoryClock(AT), real = CRYPTO.crypto;
  const crypto = { ...real, available: async () => { if (stall) await stall; return real.available(); } };
  const link = composeWalletLink(OPTS, { store: createMemoryStore(), transport: t.transport, clock, ...CRYPTO, crypto });
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  stall = new Promise(r => { release = r; });
  t.socks[0]!.close(); await quiet();

  const r = link.request({ method: 'eth_sendTransaction', params: [] }); r.catch(() => {});
  clock.advance(300000);
  await assert.rejects(r, /did not answer/);
  stall = null; release(); await quiet();

  assert.deepEqual(w.seen, []);
  assert.equal(link.asking(), 0);
});
