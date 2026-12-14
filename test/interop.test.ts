/* Interop: this library's client as the dapp, the official @walletconnect/sign-client as the wallet,
   a stand-in relay between them. */
import assert from 'node:assert/strict';
import { SignClient } from '@walletconnect/sign-client';
import { createSystemClock } from '../src/adapters/clock/system.ts';
import { createWebCrypto, createWebRandom } from '../src/adapters/crypto/webcrypto.ts';
import { createMemoryStore } from '../src/adapters/store/memory.ts';
import { open, seal } from '../src/core/cipher.ts';
import { composeWalletLink } from '../src/core/link.ts';
import type { Late } from '../src/core/link.ts';
import type { Socket } from '../src/core/ports.ts';
import { startRelay } from './relay.ts';

/* RELAY=wss://relay.walletconnect.org PROJECT=<id> runs the same checks through the real relay. */
const PORT = 18555, LIVE = process.env['RELAY'], URL_ = LIVE || 'ws://127.0.0.1:' + PORT, PROJECT = process.env['PROJECT'] || 'test', ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const step = (name: string) => console.log('ok  ' + name);

/* The cipher is checked against the official client's own library in test/envelope.test.ts and by
   every message below; here, only that it round-trips and refuses a changed byte. */
{
  const key = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = seal(key, iv, new TextEncoder().encode('x'.repeat(200)));
  assert.equal(new TextDecoder().decode(open(key, iv, sealed)), 'x'.repeat(200));
  sealed[5]! ^= 1; assert.throws(() => open(key, iv, sealed), /bad tag/);
  step('cipher round-trips and refuses a changed byte');
}

const relay = LIVE ? { log: [], close: async () => {} } : startRelay(PORT);
process.on('unhandledRejection', e => console.log('UNHANDLED', e && (e as Error).message));
/* The official client expects storage that copies, as a real one does by serialising. */
const mem = () => { const m = new Map<string, unknown>(), c = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))); return { getKeys: async () => [...m.keys()], getEntries: async <T>() => [...m.entries()].map(([k, v]) => [k, c(v)] as [string, T]), getItem: async (k: string) => c(m.get(k)), setItem: async (k: string, v: unknown) => { m.set(k, c(v)); }, removeItem: async (k: string) => { m.delete(k); } }; };
const wallet = await SignClient.init({ projectId: PROJECT, relayUrl: URL_, logger: process.env['WCLOG'] || 'silent', storage: mem(), telemetryEnabled: false,
  /* With its queue on, this version of the official client handles one inbound request twice when its
     verify lookup is slow (it is: the lookup leaves the machine), and the second pass re-queues a
     request already answered, which blocks every later one. Seen in its debug log; the relay
     delivered the message once. A wallet is a different code base, so this is the harness's problem. */
  signConfig: { disableRequestQueue: true },
  metadata: { name: 'Test Wallet', description: 'the official client', url: 'https://wallet.example', icons: [], redirect: { native: 'testwallet://', universal: 'https://wallet.example/app' } } });
/* The official client's event payloads, read by the fields the protocol names. */
const proposals: any[] = [], requests: any[] = [];
const gates: (() => void)[] = [], gated = [0, 1].map(i => new Promise<void>(r => { gates[i] = r; })); let held8453 = 0;
wallet.on('session_proposal', async ev => {
  proposals.push(ev);
  const { acknowledged } = await wallet.approve({ id: ev.id, namespaces: { eip155: { accounts: ['eip155:1:' + ADDR, 'eip155:8453:' + ADDR], methods: ['eth_sendTransaction', 'personal_sign', 'wallet_switchEthereumChain'], events: ['chainChanged', 'accountsChanged'] } } });
  await acknowledged();
});
wallet.on('session_request', async ev => {
  requests.push(ev);
  const m = ev.params.request.method;
  if (ev.params.chainId === 'eip155:8453') await gated[held8453++];
  const response = m === 'personal_sign' ? { id: ev.id, jsonrpc: '2.0', error: { code: 4001, message: 'User rejected.' } } : { id: ev.id, jsonrpc: '2.0', result: '0x' + 'ab'.repeat(32) };
  await wallet.respond({ topic: ev.topic, response }).catch((e: Error) => console.log('respond failed:', e.message));
});

/* Node's own WebSocket behind the transport port, kept in a list so a test can drop them. */
const socks: WebSocket[] = [];
const ports = { store: createMemoryStore(), clock: createSystemClock(), crypto: createWebCrypto(), random: createWebRandom(), transport: (u: string) => { const s = new WebSocket(u); socks.push(s); return s as unknown as Socket; } };
const opts = { projectId: PROJECT, relayUrl: URL_, chains: [1, 8453], metadata: { name: 'wc44 test', description: 'test dapp', url: 'https://dapp.example', icons: [] } };
let dapp = composeWalletLink(opts, ports); dapp.on('error', e => console.log('dapp error:', e.message));

const { uri, approval } = await dapp.connect();
assert.match(uri, /^wc:[0-9a-f]{64}@2\?expiryTimestamp=\d+&relay-protocol=irn&symKey=[0-9a-f]{64}$/);
await wallet.pair({ uri });
const session = await approval;
assert.deepEqual(session.accounts, [ADDR]); assert.deepEqual(session.chains, [1, 8453]); assert.equal(session.chain, 1);
assert.equal(session.wallet.name, 'Test Wallet'); assert.equal(dapp.wake(), 'https://wallet.example/app');
assert.equal(proposals[0].params.proposer.metadata.name, 'wc44 test');
step('the official wallet reads the proposal, approves, and the session settles');
await new Promise(r => setTimeout(r, 300));
assert.equal(wallet.session.getAll().length, 1); assert.equal(wallet.session.getAll()[0]!.acknowledged, true);
step('the wallet sees the settlement acknowledged');

const tx = { from: ADDR, to: ADDR, value: '0x0', data: '0x' + '11'.repeat(20000) };
const hash = await dapp.request({ method: 'eth_sendTransaction', params: [tx] });
assert.equal(hash, '0x' + 'ab'.repeat(32));
assert.deepEqual(requests[0].params.request.params, [tx]); assert.equal(requests[0].params.chainId, 'eip155:1');
step('a 20 KB transaction request reaches the wallet intact and its answer comes back');

await assert.rejects(dapp.request({ method: 'personal_sign', params: ['0x00', ADDR] }), (e: Error & { code?: number }) => e.code === 4001 && /rejected/i.test(e.message));
step('a refusal comes back as an error with the wallet\'s code');

await wallet.emit({ topic: wallet.session.getAll()[0]!.topic, event: { name: 'chainChanged', data: 8453 }, chainId: 'eip155:8453' });
await new Promise(r => setTimeout(r, 300));
assert.equal(dapp.session()!.chain, 8453);
await wallet.ping({ topic: wallet.session.getAll()[0]!.topic });
step('a chain change and a ping from the wallet are taken and answered');

/* A phone drops the page's socket while the wallet app is in front. The page is still there: the
   request it is waiting on resolves once the socket is back, from what the relay held. */
const held = dapp.request({ method: 'eth_sendTransaction', params: [{ from: ADDR, to: ADDR, value: '0x2' }], chain: 8453 });
while (requests.length < 3) await new Promise(r => setTimeout(r, 20));
socks.forEach(x => x.close());
await new Promise(r => setTimeout(r, 100));
gates[0]!();
assert.equal(await held, '0x' + 'ab'.repeat(32));
step('a socket dropped while the wallet decides is reopened and the answer still resolves the request');

/* The harder phone case: the page itself was reloaded. Its client is gone, the wallet answers
   into the relay's mailbox, and a new client built from the stored record collects the answer
   as an event. */
const lost = dapp.request({ method: 'eth_sendTransaction', params: [{ from: ADDR, to: ADDR, value: '0x1' }], chain: 8453 });
lost.catch(() => {});
while (requests.length < 4) await new Promise(r => setTimeout(r, 20));
dapp.close();
await new Promise(r => setTimeout(r, 100));
gates[1]!();
await new Promise(r => setTimeout(r, 300));
dapp = composeWalletLink(opts, ports);
const results: Late[] = []; dapp.on('result', r => results.push(r));
const back = await dapp.resume();
assert.deepEqual(back!.accounts, [ADDR]); assert.equal(back!.chain, 8453);
while (!results.length) await new Promise(r => setTimeout(r, 20));
assert.equal(results[0]!.id, lost.id); assert.equal(results[0]!.method, 'eth_sendTransaction'); assert.equal(results[0]!.result, '0x' + 'ab'.repeat(32));
step('after a reload, the stored session resumes and the answer given meanwhile arrives as an event');

await dapp.disconnect();
await new Promise(r => setTimeout(r, 300));
assert.equal(dapp.session(), null); assert.equal(wallet.session.getAll().length, 0);
step('disconnect ends the session on both sides');

console.log('relay saw tags:', [...new Set(relay.log.map(l => l.tag))].sort().join(' '));
await relay.close();
process.exit(0);
