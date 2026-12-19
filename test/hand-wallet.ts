// The wallet's side of a relay session, played by hand over the official client's own cipher and
// key agreement, for the tests that need a wallet which does exactly what they say.
import { createHash } from 'node:crypto';
import { decrypt, deriveSymKey, encrypt, generateKeyPair } from '@walletconnect/utils';
import type { MemoryRelay } from '../src/adapters/socket/memory.ts';

export const ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
export const sha = (hex: string) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

/** A wallet: approves the proposal in `uri`, settles a session, and answers requests with `answer`.
    With `says.hold` it gives its key and stops there: `settle()` and `refuse()` are the test's to call. */
export function handWallet(relay: MemoryRelay, uri: string, answer: (method: string) => { result?: unknown; error?: { code: number; message: string } } | null, says: { metadata?: unknown; accounts?: unknown; expiry?: unknown; hold?: boolean } = {}) {
  const peer = relay.peer(), pairing = uri.slice(3, 67), symKey = new URL(uri.replace('wc:', 'wc://')).searchParams.get('symKey')!;
  const kp = generateKeyPair(), seen: { method: string; chainId: string }[] = [], params: unknown[] = [], ids: number[] = [];
  let topic = '', key = '', proposal = 0;
  const send = (t: string, k: string, o: unknown, tag: number) => peer.publish(t, encrypt({ symKey: k, message: JSON.stringify(o) }), tag);
  const settle = (id = 77, accounts = says.accounts) => send(topic, key, { id, jsonrpc: '2.0', method: 'wc_sessionSettle', params: {
    relay: { protocol: 'irn' }, expiry: 'expiry' in says ? says.expiry : 4_000_000_000, controller: { publicKey: kp.publicKey, metadata: says.metadata || { name: 'Hand Wallet', redirect: { native: 'hand://' } } },
    namespaces: { eip155: { accounts: accounts || ['eip155:8453:' + ADDR, 'eip155:1:' + ADDR], methods: [], events: [] } },
  } }, 1102);
  peer.subscribe(pairing, message => {
    const p = JSON.parse(decrypt({ symKey, encoded: message }));
    key = deriveSymKey(kp.privateKey, p.params.proposer.publicKey); topic = sha(key); proposal = p.id;
    peer.subscribe(topic, m => {
      /* Another peer may publish what is not a message at all; this wallet lets it pass. */
      let q; try { q = JSON.parse(decrypt({ symKey: key, encoded: m })); } catch { return; }
      if (q.method !== 'wc_sessionRequest') return;
      seen.push({ method: q.params.request.method, chainId: q.params.chainId }); params.push(q.params.request.params); ids.push(q.id);
      const a = answer(q.params.request.method); if (a) send(topic, key, { id: q.id, jsonrpc: '2.0', ...a }, 1109);
    });
    send(pairing, symKey, { id: p.id, jsonrpc: '2.0', result: { relay: { protocol: 'irn' }, responderPublicKey: kp.publicKey } }, 1101);
    if (!says.hold) settle();
  });
  return {
    seen, params, ids, proposalOn: pairing, send: (o: unknown, tag: number) => send(topic, key, o, tag), topic: () => topic, settle,
    refuse: () => send(pairing, symKey, { id: proposal, jsonrpc: '2.0', error: { code: 5000, message: 'User rejected.' } }, 1101),
    /** Publishes again, byte for byte, the `n`th message this relay has carried: what a relay that kept it can do. */
    replay: (n: number) => { const m = relay.published[n]!; return peer.publish(m.topic, m.message, m.tag); },
  };
}
