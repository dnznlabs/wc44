// The relay client through the memory relay, with the wallet's side played by hand over the
// official client's own cipher and key agreement.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { decrypt, deriveSymKey, encrypt, generateKeyPair } from '@walletconnect/utils';
import { createWebCrypto, createWebRandom } from '../src/adapters/crypto/webcrypto.ts';
import { createMemoryRelay, type MemoryRelay } from '../src/adapters/socket/memory.ts';
import { createMemoryStore } from '../src/adapters/store/memory.ts';
import { composeWalletLink, type LinkPorts } from '../src/core/link.ts';

const CRYPTO = { crypto: createWebCrypto(), random: createWebRandom() };
const ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const OPTS = { projectId: 'test', chains: [1, 8453], metadata: { name: 'unit', url: 'https://dapp.example' } };
const sha = (hex: string) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
const tick = () => new Promise(r => setTimeout(r, 5));
const until = async (f: () => unknown) => { for (let i = 0; i < 400 && !f(); i++) await tick(); assert.ok(f(), 'timed out'); };

function setup(now = Date.now) {
  const relay = createMemoryRelay(), store = createMemoryStore();
  const ports: LinkPorts = { store, transport: relay.transport, now, ...CRYPTO };
  return { relay, store, ports, link: composeWalletLink(OPTS, ports) };
}

/** A wallet: approves the proposal in `uri`, settles a session, and answers requests with `answer`. */
function wallet(relay: MemoryRelay, uri: string, answer: (method: string) => { result?: unknown; error?: { code: number; message: string } } | null) {
  const peer = relay.peer(), pairing = uri.slice(3, 67), symKey = new URL(uri.replace('wc:', 'wc://')).searchParams.get('symKey')!;
  const kp = generateKeyPair(), seen: { method: string; chainId: string }[] = [];
  let topic = '', key = '';
  const send = (t: string, k: string, o: unknown, tag: number) => peer.publish(t, encrypt({ symKey: k, message: JSON.stringify(o) }), tag);
  peer.subscribe(pairing, message => {
    const p = JSON.parse(decrypt({ symKey, encoded: message }));
    key = deriveSymKey(kp.privateKey, p.params.proposer.publicKey); topic = sha(key);
    peer.subscribe(topic, m => {
      const q = JSON.parse(decrypt({ symKey: key, encoded: m }));
      if (q.method !== 'wc_sessionRequest') return;
      seen.push({ method: q.params.request.method, chainId: q.params.chainId });
      const a = answer(q.params.request.method); if (a) send(topic, key, { id: q.id, jsonrpc: '2.0', ...a }, 1109);
    });
    send(pairing, symKey, { id: p.id, jsonrpc: '2.0', result: { relay: { protocol: 'irn' }, responderPublicKey: kp.publicKey } }, 1101);
    send(topic, key, { id: 77, jsonrpc: '2.0', method: 'wc_sessionSettle', params: {
      relay: { protocol: 'irn' }, expiry: 4_000_000_000, controller: { publicKey: kp.publicKey, metadata: { name: 'Hand Wallet', redirect: { native: 'hand://' } } },
      namespaces: { eip155: { accounts: ['eip155:8453:' + ADDR, 'eip155:1:' + ADDR], methods: [], events: [] } },
    } }, 1102);
  });
  return { seen, proposalOn: pairing, send: (o: unknown, tag: number) => send(topic, key, o, tag), topic: () => topic };
}

test('connect gives a pairing link whose topic is the hash of its key, good for five minutes', async () => {
  const { link } = setup(() => 1_800_000_000_000);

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

test('an approval settles the session with the wallet\'s accounts, chains and name', async () => {
  const { link, relay } = setup();
  const { uri, approval } = await link.connect();
  const sessions: unknown[] = []; link.on('session', s => sessions.push(s));

  wallet(relay, uri, () => null);
  const session = await approval;

  assert.deepEqual(session.accounts, [ADDR]);
  assert.deepEqual(session.chains, [8453, 1]);
  assert.equal(session.chain, 8453);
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
  const b = await link.request({ method: 'eth_sendTransaction', params: [{}], chain: 1 });

  assert.equal(a, '0xfeed'); assert.equal(b, '0xfeed');
  assert.deepEqual(w.seen, [{ method: 'personal_sign', chainId: 'eip155:8453' }, { method: 'eth_sendTransaction', chainId: 'eip155:1' }]);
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
  w.send({ id: 91, jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name: 'accountsChanged', data: ['eip155:1:0xabc'] }, chainId: 'eip155:1' } }, 1110);
  await until(() => accounts.length);

  assert.deepEqual(chains, [1]); assert.deepEqual(accounts, [['0xabc']]);
  assert.equal(link.session()!.chain, 1); assert.deepEqual(link.session()!.accounts, ['0xabc']);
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
  const { relay, ports } = setup();
  const link = composeWalletLink({ ...OPTS, retryMs: 1 }, ports);
  const { uri, approval } = await link.connect();
  const w = wallet(relay, uri, () => null);
  await approval;
  const held = link.request({ method: 'eth_sendTransaction', params: [{}] });
  await until(() => w.seen.length);

  relay.drop();
  await tick();
  w.send({ id: held.id, jsonrpc: '2.0', result: '0xheld' }, 1109);

  assert.equal(await held, '0xheld');
  assert.equal(relay.urls.length, 2);
});

test('resume forgets a pairing and a session that have expired', async () => {
  let t = 1_800_000_000_000;
  const { link, relay, ports, store } = setup(() => t);
  const { uri, approval } = await link.connect();
  wallet(relay, uri, () => null);
  await approval;
  link.close();

  t = 4_000_000_001_000;
  const session = await composeWalletLink(OPTS, ports).resume();

  assert.equal(session, null);
  assert.equal(JSON.parse(store.get()!).session, null);
});

test('a store holding something that is not a record is treated as empty', async () => {
  const relay = createMemoryRelay(), store = createMemoryStore('{not json');

  const link = composeWalletLink(OPTS, { store, transport: relay.transport, now: Date.now, ...CRYPTO });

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

  assert.deepEqual(links.map(l => l.name), ['MetaMask', 'Trust', 'Rainbow', 'Coinbase', 'Any wallet']);
  assert.equal(links[0]!.href, 'https://metamask.app.link/wc?uri=wc%3Aabc%402%3Fx%3D1%26y%3D2');
  assert.equal(links[4]!.href, 'wc:abc@2?x=1&y=2');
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
