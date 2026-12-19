// A WalletConnect v2 dapp client: reach a wallet app from an ordinary page, read its accounts, ask
// it to sign or send. It speaks the relay's JSON-RPC over one socket and nothing else, so a page
// that uses it contacts the relay host only.
import { hex, unhex } from './bytes.ts';
import { createEmitter } from './emitter.ts';
import { decode, encode } from './envelope.ts';
import { relayJwt } from './jwt.ts';
import type { Clock, Cryptography, Keypair, Random, Socket, Store, Transport } from './ports.ts';

/** What a wallet says about itself, or a dapp about itself to the wallet. A wallet's is untrusted:
    every string is whatever the peer sent, so a page shows it as text or sets it as an attribute,
    and never as markup. `url` is kept only as an https link and `icons` only as `safeIcon`
    does, so each may go in an `href` or a `src`. `redirect` keeps `native` only as a bare app
    scheme and `universal` only as https, and `wake()` is the only way to it. */
export interface Metadata {
  name?: string;
  description?: string;
  url?: string;
  icons?: string[];
  redirect?: { native?: string; universal?: string };
}

export interface Session {
  /** The session's own chain's accounts first, then those the wallet approved on the page's other chains. */
  accounts: string[];
  chains: number[];
  chain: number;
  wallet: Metadata;
  expiry?: number | undefined;
}

export interface Capabilities { relay: boolean }

export interface Ask { method: string; params?: unknown; chain?: number | undefined }

/** `id` is there so a page can match a `result` event after a reload. Only the relay gives one. */
export type Asked = Promise<unknown> & { id?: number };

export type WalletError = Error & { code?: number | undefined };

/** An answer that arrived with nobody waiting, because the page was reloaded under the wallet. */
export interface Late { id: number; method: string; result: unknown; error: WalletError | null }

export interface LinkEvents {
  status: 'online' | 'offline';
  session: Session;
  accounts: string[];
  chain: number;
  disconnect: void;
  error: Error;
  result: Late;
  /** How many requests the wallet has yet to answer, each time that changes. */
  asking: number;
}

export interface LinkOptions {
  projectId: string;
  metadata: Metadata;
  /** The first is the default. A relay session stays on these: a wallet that moves to another chain
      is not followed there, and a request for one names it in `chain`. */
  chains: number[];
  relayUrl?: string | undefined;
  methods?: string[] | undefined;
  retryMs?: number | undefined;
  /** How long the relay has to open a connection or answer a call, in milliseconds. Default 15000. */
  relayMs?: number | undefined;
}

export interface LinkPorts { store: Store; transport: Transport; clock: Clock; crypto: Cryptography; random: Random }

export interface WalletLink {
  on<K extends keyof LinkEvents>(name: K, f: (v: LinkEvents[K]) => void): void;
  session(): Session | null;
  /** What this browser can do, to be read before offering it: `relay` is false where the
      cryptography the relay needs is missing, and `connect()` would be refused. */
  capabilities(): Promise<Capabilities>;
  /** Picks up whatever a reload interrupted. Call once at load and again when the page becomes
      visible; resolves to the session, or null. */
  resume(): Promise<Session | null>;
  /** Starts a pairing. `uri` is what the wallet is given; `approval` settles when it answers. */
  connect(): Promise<{ uri: string; approval: Promise<Session> }>;
  /** The link of a pairing that was offered and is neither answered nor out of time, or null. It
      outlives a reload, which a phone's browser may do while its user is in the wallet. */
  pairing(): string | null;
  /** One link per well-known wallet that hands it the pairing; the last is the bare `wc:` URI. */
  links(uri: string): { name: string; href: string }[];
  /** Where to send the user so the wallet comes to the front for an approval, if it said. The
      wallet's app scheme comes before its https link, which for Trust opens a website (#20). */
  wake(): string | null;
  /** How many requests the wallet has yet to answer: when it is not 0, `wake()` leads to something to approve. */
  asking(): number;
  request(q: Ask): Asked;
  /** Moves the session to another of the page's chains the wallet approved. The wallet is not
      asked: each request names its chain. */
  switch(chain: number): Promise<void>;
  /** Ends the session, and withdraws a pairing still on offer. */
  disconnect(): Promise<void>;
  /** Stops this client without ending the session: the stored record still resumes it. */
  close(): void;
}

interface Namespaces { eip155?: { accounts?: string[] } }
interface Pairing { id: number; topic: string; key: string; priv: string; pub: string; expiry: number; sent?: boolean; session?: { topic: string; key: string } }
interface Record_ { topic: string; key: string; settled: boolean; done?: number[]; last?: { [kind: string]: number }; expiry?: number; namespaces?: Namespaces; peer?: Metadata; chain?: number; accounts?: string[] }
interface State { rk: Keypair | null; pending: Pairing | null; session: Record_ | null; reqs: { [id: string]: string }; byes: Bye[] }
/* A delete the relay has not taken yet, with the key to send it in, until its session would have ended anyway. */
interface Bye { topic: string; key: string; expiry: number }
/* A decrypted message. The topic's key authenticates it, which says only that the peer sent it:
   whoever scanned the code is the peer. What is kept from it goes through the checks below. */
interface Wire { id: number; method?: string; params?: any; result?: any; error?: { code?: number; message?: string } }
interface Waiter { resolve(v: unknown): void; reject(e: Error): void }

/* Wallet-to-dapp requests this client answers, with the tag and lifetime of each answer. Anything
   else arriving as a request is ignored, which is also how its own messages are dropped when a
   relay hands them back. */
const INBOUND: { [method: string]: [tag: number, ttl: number] } = { wc_sessionSettle: [1103, 300], wc_sessionUpdate: [1105, 86400], wc_sessionExtend: [1107, 86400], wc_sessionEvent: [1111, 300], wc_sessionDelete: [1113, 86400], wc_sessionPing: [1115, 86400] };
const METHODS = ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4', 'wallet_switchEthereumChain', 'wallet_addEthereumChain'];
/* Trust by its app scheme: its https link opens its website, not the app (#20). No Coinbase Wallet: it takes a pairing by neither its camera nor its link (#19). */
const WALLETS = [
  ['MetaMask', 'https://metamask.app.link/wc?uri='], ['Trust', 'trust://wc?uri='],
  ['Rainbow', 'https://rnbwapp.com/wc?uri='], ['Any wallet', ''],
] as const;

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
export const ACCOUNT = /^0x[0-9a-f]{40}$/i;
const UNSAFE = /^(javascript|data|vbscript|blob|file)$/i;
/* An account as CAIP-10 on an EVM chain, or null. */
const caip = (v: unknown): [chain: number, account: string] | null => { const m = /^eip155:([1-9]\d{0,14}):(0x[0-9a-f]{40})$/i.exec(String(v)); return m ? [Number(m[1]), m[2]!] : null; };
/* An icon the page may put in an `img`: fetched over https from a host of its own, or an image
   carried in the link itself, which is the only form EIP-6963 allows a browser wallet. */
export const safeIcon = (v: unknown): v is string => /^(https:\/\/[^\s"'<>\\/@?#]+([/?#]|$)|data:image\/)/i.test(str(v) || '');
/* Where `wake()` may send the visitor, at the moment they expect an approval: a wallet app by its
   bare scheme, `name://` and nothing the app would act on after it, or an https link (#59 F5). */
const appLink = (v: unknown) => { const u = str(v) || '', m = /^([a-z][a-z0-9+.-]*):\/\/$/i.exec(u); return m && !UNSAFE.test(m[1]!) && !/^(https?|wss?|ftp)$/i.test(m[1]!) ? u : undefined; };
/* An https link with a host of its own: `https:/path` is the page's own origin to a browser, and a
   name before an `@` only hides the host after it. */
const webLink = (v: unknown) => { const u = str(v) || ''; return /^https:\/\/[^\s"'<>\\/@?#]+([/?#][^\s"'<>\\]*)?$/i.test(u) ? u : undefined; };
const metadata = (v: any): Metadata => {
  const m: Metadata = {}, r = (v && v.redirect) || {}, name = str(v && v.name), description = str(v && v.description), url = webLink(v && v.url), native = appLink(r.native), universal = webLink(r.universal);
  if (name) m.name = name; if (description) m.description = description; if (url) m.url = url;
  if (v && Array.isArray(v.icons)) m.icons = v.icons.filter(safeIcon);
  if (native || universal) m.redirect = { ...(native && { native }), ...(universal && { universal }) };
  return m;
};
const namespaces = (v: any): Namespaces => ({ eip155: { accounts: (v && v.eip155 && Array.isArray(v.eip155.accounts) ? v.eip155.accounts : []).filter(caip) } });
const expiry = (v: unknown): number | undefined => (Number.isSafeInteger(v) ? v as number : undefined);
const HEX = /^[0-9a-f]{64}$/, B64 = /^[A-Za-z0-9+/]{40,200}={0,2}$/, WEEK = 604800;
/* The stored record is read back from a place other scripts and older versions also write. One
   that is not the shape this client writes is no record, rather than a state to run from. */
const stored = (text: string | null): State | null => {
  let v: any; try { v = JSON.parse(text || ''); } catch { return null; }
  const keyed = (r: any) => !r || (HEX.test(r.topic) && HEX.test(r.key));
  return v && typeof v == 'object' && v.reqs && typeof v.reqs == 'object' && keyed(v.pending) && keyed(v.pending && v.pending.session) && keyed(v.session)
    && (!v.pending || (Number.isSafeInteger(v.pending.id) && Number.isSafeInteger(v.pending.expiry) && typeof v.pending.priv == 'string'))
    && (!v.session || !v.session.settled || (Number.isSafeInteger(v.session.chain) && Number.isSafeInteger(v.session.expiry)))
    && (!v.session || !v.session.done || (Array.isArray(v.session.done) && v.session.done.length <= 50 && v.session.done.every(Number.isSafeInteger)))
    && (!v.session || v.session.last === undefined || (v.session.last && typeof v.session.last == 'object' && Object.values(v.session.last).every(Number.isSafeInteger)))
    /* An unsettled session is only ever the far end of a pairing still waiting. */
    && (!v.session || v.session.settled || !!v.pending)
    && !Array.isArray(v.reqs) && Object.keys(v.reqs).length <= 50 && Object.entries(v.reqs).every(([id, m]) => /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(+id) && typeof m == 'string')
    && (!v.byes || (Array.isArray(v.byes) && v.byes.length <= 8 && v.byes.every((b: any) => b && keyed(b) && Number.isSafeInteger(b.expiry))))
    && (!v.rk || (B64.test(v.rk.pub) && B64.test(v.rk.priv))) ? { rk: v.rk || null, pending: v.pending || null, session: v.session && kept(v.session), reqs: v.reqs, byes: v.byes || [] } : null;
};
/* What a session shows goes through the checks it passed on the wire again, since the record may
   have been written by something else; the page's chains are checked where they are known. */
const kept = (s: any): Record_ => {
  const k = { ...s, namespaces: namespaces(s.namespaces), peer: metadata(s.peer) }, a = (Array.isArray(s.accounts) ? s.accounts : []).filter((a: unknown) => typeof a == 'string' && ACCOUNT.test(a));
  /* With none left, the session's accounts are its namespaces' again, as on the wire. */
  if (a.length) k.accounts = a; else delete k.accounts;
  return k;
};

const fail = (message: unknown, fallback: string, code?: unknown): WalletError => Object.assign(new Error(str(message) || fallback), { code: Number.isSafeInteger(code) ? code as number : undefined });

/** A dapp's connection to one wallet over the relay. `createWalletLink` in `src/index.ts` is this
    with a browser's adapters filled in. */
export function composeWalletLink(o: LinkOptions, { store, transport, clock, crypto, random }: LinkPorts): WalletLink {
  const relayUrl = o.relayUrl || 'wss://relay.walletconnect.org';
  const { on, emit } = createEmitter<LinkEvents>();
  /* Everything that has to outlive a reload, because a phone may reload the page while the wallet
     app is in front: the proposal in flight, the session, and the ids of requests still open. */
  /* A store that cannot be read is an empty one, and one that cannot be written loses the record,
     not the page's answers or events: every change is told whatever the store does (`save`). */
  const st: State = (() => { try { return stored(store.get()); } catch { return null; } })() || { rk: null, pending: null, session: null, reqs: {}, byes: [] };
  /* Nor does a stored pairing outlive its five minutes from now. */
  if (st.pending) st.pending.expiry = Math.min(st.pending.expiry, Math.floor(clock.now() / 1000) + 300);
  /* One dropped because the page's chains changed is still ended with the wallet, at the next opening (2026-12-18f F6). */
  { const s = st.session; if (s && s.settled && !(o.chains.includes(s.chain!) && s.namespaces!.eip155!.accounts!.some(a => caip(a)![0] === s.chain))) { st.session = null; st.byes = [...st.byes, { topic: s.topic, key: s.key, expiry: s.expiry! }].slice(-8); }
    /* No session outlives the protocol's week from now, whoever wrote it. */
    else if (s && s.settled) s.expiry = Math.min(s.expiry!, Math.floor(clock.now() / 1000) + WEEK); }
  /* A closed client writes nothing: a newer one may own the record now. */
  const save = () => { if (closed) return; try { store.set(JSON.stringify(st)); } catch (e) { emit('error', e as Error); } };

  let ws: Socket | null = null, opening: Promise<void> | null = null, quits = 0, rid = 0, seq = 0, closed = false, retrying = false, delay = 0, taking = 0, badLen = 0;
  const early: Wire[] = [];
  const wait = o.relayMs || 15000;
  const calls = new Map<string, Waiter>(), waits = new Map<number, Waiter>(), seen = new Set<string>(), bad = new Set<string>();
  let approval: { resolve(s: Session): void; reject(e: Error): void } | null = null;

  const keys = () => { const k: { [topic: string]: string } = {}; if (st.pending) k[st.pending.topic] = st.pending.key; if (st.session) k[st.session.topic] = st.session.key; return k; };
  const asked = (chain: number) => o.chains.includes(chain);
  /* The counter starts somewhere random below 500, so two tabs on one record asking in one
     millisecond share an id about one time in 500 rather than always (2026-12-18f F4), while a
     tab's own ids still rise through a millisecond's first five hundred. */
  const payloadId = () => clock.now() * 1000 + (seq++ % 1000);
  { const r = random(2); seq = (r[0]! * 256 + r[1]!) % 500; }
  const secs = () => Math.floor(clock.now() / 1000);
  const pairing = () => { const p = st.pending; return p && p.sent && !p.session && p.expiry > secs() ? 'wc:' + p.topic + '@2?expiryTimestamp=' + p.expiry + '&relay-protocol=irn&symKey=' + p.key : null; };
  /* A request's id starts with the time it was made, and the wallet is given 300 s for it. */
  const fresh = (id: number | string) => Math.floor(+id / 1000) > clock.now() - 300000;
  const asking = () => Object.keys(st.reqs).filter(fresh).length, told = () => emit('asking', asking());

  /* Said once, in plain words, wherever the relay is about to be used: a pairing, a resumed session. */
  const able = async () => { if (!await crypto.available()) throw new Error('this browser cannot reach a wallet by relay'); };

  function rpc(method: string, params: unknown, keep?: boolean): Promise<unknown> {
    return new Promise((resolve, reject) => {
      /* Within 2^53, so the counter is not lost to rounding and two calls in one millisecond differ. */
      /* The socket can drop between `online()` and here (2026-12-18f F30). */
      const id = String(clock.now() * 1000 + (rid++ % 1000)), sock = ws; if (!sock) return reject(new Error('the relay is not connected'));
      calls.set(id, { resolve, reject }); sock.send(JSON.stringify({ id, jsonrpc: '2.0', method, params }));
      /* A relay that takes a call and never answers it is hung up on, so the next call opens afresh;
         with `keep`, a call nothing else waits on, the socket stays for those that do. */
      clock.after(wait, () => { if (calls.delete(id)) { reject(new Error('the relay did not answer')); if (!keep) sock.close(); } });
    });
  }
  /* One loop reopens the socket while there is a session or somebody waits on the wallet, slower
     each time until the wallet is heard from again. A phone drops the socket while the wallet app is in front, and
     the relay hands over what it held. */
  const wanted = () => !closed && (waits.size > 0 || !!live() || !!(st.pending && st.pending.expiry > secs()));
  /* Nobody needs the relay now, so it is not kept listening to this visitor. */
  const idle = () => { if (!wanted() && ws) ws.close(); };
  function again(): void {
    if (retrying || !wanted()) return;
    retrying = true; delay = Math.min(delay * 2 || o.retryMs || 1000, 30000);
    clock.after(delay, () => { retrying = false; if (wanted()) online().catch(again); });
  }
  /** One open socket, subscribed to every topic there is a key for. Opening again after a drop is
      how a page catches up: the relay holds what was published while nobody was listening. */
  function online(): Promise<void> {
    if (closed) return Promise.reject(new Error('this client was closed'));
    if (ws && ws.readyState === 1) return Promise.resolve();
    if (opening) return opening;
    let held: any[] = [];
    opening = (async () => {
      await able();
      if (!st.rk) { st.rk = await crypto.signingKey(); save(); }
      /* A stored key that cannot sign is replaced, not kept failing every opening. */
      const jwt = await relayJwt(st.rk, relayUrl, clock, crypto, random).catch(async () => { st.rk = await crypto.signingKey(); save(); return relayJwt(st.rk, relayUrl, clock, crypto, random); });
      const sock = transport(relayUrl + '/?auth=' + jwt + '&projectId=' + encodeURIComponent(o.projectId) + '&ua=' + encodeURIComponent('wc-2/js-2.26.1/browser/walletlink'));
      await new Promise<void>((resolve, reject) => {
        sock.onopen = resolve; sock.onerror = () => reject(new Error('relay unreachable')); sock.onclose = e => reject(new Error('relay refused the connection' + (e && e.reason ? ': ' + e.reason : '')));
        clock.after(wait, () => { if (sock.readyState !== 1) { reject(new Error('relay unreachable')); sock.close(); } });
      });
      /* Closed while it opened: the socket is not kept. */
      if (closed) { sock.close(); throw new Error('this client was closed'); }
      ws = sock;
      /* The relay is not trusted either: a frame that is not what the protocol says is dropped, and
         one past 2 MiB, room for a fetch's few held messages, is not read at all. */
      sock.onmessage = e => { if (typeof e.data != 'string' || e.data.length > 2097152) return; try { inbound(JSON.parse(e.data), sock); } catch (x) { emit('error', x as Error); } };
      sock.onclose = () => {
        /* A socket already replaced has nothing of the live one's to fail. */
        if (ws !== sock) return;
        ws = null; calls.forEach(c => c.reject(new Error('relay connection lost'))); calls.clear(); emit('status', 'offline');
        again();
      };
      const topics = Object.keys(keys());
      if (topics.length) {
        /* A socket that could not subscribe would hear nothing: it is closed, so the loop opens another. */
        await rpc('irn_batchSubscribe', { topics }).catch(e => { sock.close(); throw e; });
        /* Nor one that could not say what it held: the loop opens another and asks again. */
        const got = await rpc('irn_batchFetchMessages', { topics }).catch(e => { sock.close(); throw e; }) as { messages?: unknown } | null;
        held = got && Array.isArray(got.messages) ? got.messages : [];
      }
      emit('status', 'online');
      /* Owed deletes go out beside whatever opened the relay, never in its way. */
      farewell().catch(() => {});
    })().finally(() => { opening = null; });
    /* A socket that never opened is tried again too, while somebody needs it. */
    opening.catch(() => again());
    /* What the relay held is handed over only once the opening is over: handling it may publish,
       and a publish that found the opening still under way would wait on itself. One held message
       the client cannot read must not stop the rest. */
    return opening.then(async () => { for (const m of held.splice(0)) await message(m && m.topic, m && m.message).catch(e => emit('error', e)); });
  }
  async function publish(topic: string, obj: unknown, tagNo: number, ttl: number, prompt?: boolean): Promise<void> {
    /* The key is taken first: what is being sent may be the last word on a topic about to be forgotten. */
    const key = keys()[topic]; if (!key) throw new Error('a new pairing was started');
    await online();
    await rpc('irn_publish', { topic, message: encode(key, obj, random(12)), ttl, prompt: !!prompt, tag: tagNo });
  }

  function inbound(p: any, sock: Socket): void {
    if (p.method === 'irn_subscription') {
      sock.send(JSON.stringify({ id: p.id, jsonrpc: '2.0', result: true }));
      message(p.params.data.topic, p.params.data.message).catch(e => emit('error', e));
    } else if (calls.has(String(p.id))) {
      const c = calls.get(String(p.id))!; calls.delete(String(p.id));
      /* Built from text only: an error the relay shaped to throw would leave the call unsettled. */
      if (p.error) c.reject(fail(p.error.message, 'relay error')); else c.resolve(p.result);
    }
  }

  async function message(topic: string, text: string): Promise<void> {
    const key = keys()[topic]; if (!key) return;
    /* A relay may deliver a message twice, once live and once from the fetch after a reconnect. */
    /* A message is as long as its frame allows: a large answer to a read is still an answer. */
    if (typeof text != 'string') return;
    const mark = topic.slice(0, 8) + text.slice(-24); if (seen.has(mark)) return;
    /* One that failed is not authenticated again when the relay repeats it, nor reported again. It
       is known by its whole text, so a corrupted copy marks nothing a genuine one shares; the
       newest of them up to 2 MiB in all. */
    if (bad.has(text)) return;
    let m: Wire; try { m = decode(key, text) as Wire; } catch (e) { bad.add(text); badLen += text.length; for (const x of bad) { if (badLen <= 2097152) break; bad.delete(x); badLen -= x.length; } emit('error', e as Error); return; }
    /* Remembered only once it has proved to be the wallet's, and only the newest few hundred. */
    seen.add(mark); if (seen.size > 500) seen.delete(seen.values().next().value!);
    delay = 0;
    /* An id is a number, which is also what keeps one from naming something every object has. */
    if (!Number.isSafeInteger(m.id)) return;
    if (m.method) return request(topic, m);
    if (st.pending && topic === st.pending.topic && m.id === st.pending.id) return proposed(m);
    if (st.session && topic === st.session.topic && st.reqs[m.id]) {
      const method = st.reqs[m.id]!; delete st.reqs[m.id]; save(); told();
      const w = waits.get(m.id); waits.delete(m.id);
      const err = m.error ? fail(m.error.message, 'the wallet refused', m.error.code) : null;
      if (w) { if (err) w.reject(err); else w.resolve(m.result); }
      /* With no waiter the page was reloaded, or gave up at five minutes, while the wallet had the
         request: a sent transaction is still sent, so the answer is an event and the page decides. */
      else emit('result', { id: m.id, method, result: m.result, error: err });
    }
  }

  /** The wallet's answer to the proposal: its public key, which fixes the session's key and topic. */
  async function proposed(m: Wire): Promise<void> {
    const p = st.pending!;
    /* The wallet's first answer stands, marked before anything is awaited: a refusal after its key
       was taken, or a second answer arriving with the first, is not one. A garbled answer is none. */
    if (p.session || taking === p.id || p.expiry < secs()) return;
    const theirs = str(m.result && m.result.responderPublicKey);
    if (!m.error && (!theirs || !/^[0-9a-f]{64}$/.test(theirs))) return;
    taking = p.id;
    if (m.error) { st.pending = null; save(); settle(null, fail(m.error.message, 'the wallet declined', m.error.code)); return idle(); }
    /* A key the agreement refuses is no answer either, so the mark is taken back. */
    let key: string, topic: string;
    try { key = await crypto.sessionKey(p.priv, theirs!); topic = hex(await crypto.sha256(unhex(key))); } catch (e) { taking = 0; throw e; }
    /* A pairing replaced or withdrawn while the key was worked out has nobody waiting for its session. */
    if (st.pending !== p) return;
    p.session = { topic, key }; save();
    /* The settle request arrives on the session's topic, which only now has a name. */
    st.session = { topic, key, settled: false }; save();
    await online(); await rpc('irn_subscribe', { topic });
  }

  async function request(topic: string, m: Wire): Promise<void> {
    const spec = INBOUND[m.method!]; if (!spec || !st.session || topic !== st.session.topic) return;
    const s = st.session, q = m.params || {}, reply = () => publish(topic, { id: m.id, jsonrpc: '2.0', result: true }, spec[0], spec[1]);
    /* The relay keeps what it carried and may hand an old message over again after a reload, when
       the filter in memory is empty. Each request is acted on once: its id is kept with the
       session, the newest fifty, and one older than all of those is not new either. */
    const done = s.done ||= [];
    /* Answered again, but not acted on again: the wallet may not have had the first answer. */
    /* A delete is let through: it ends the topic, so acting on it again harms nothing (#117). */
    if (m.method !== 'wc_sessionDelete' && (done.includes(m.id) || (done.length > 49 && m.id < Math.min(...done)))) return reply().catch(() => {});
    const settling = m.method === 'wc_sessionSettle';
    /* One settle, first. A request the relay hands over before it is held, a few, and taken after it. */
    if (settling && s.settled) return;
    if (!settling && !s.settled) { if (early.length < 8 && !early.some(e => e.id === m.id)) early.push(m); return; }
    done.push(m.id); if (done.length > 50) done.splice(done.indexOf(Math.min(...done)), 1);
    /* An update or an event older than the last one of its kind applied is answered and not
       applied: the relay chooses the order it delivers in, and the wallet's ids carry the order it
       sent in. The accounts and the chain are each kept by their own last id, so a newer message about one
       never drops an older one about the other, and each moves only when a message is applied: one
       that changes nothing outranks nothing (2026-12-19 F5, 2026-12-18f F3). */
    const ev = q.event && q.event.name, kind = m.method === 'wc_sessionUpdate' || ev === 'accountsChanged' ? 'accounts' : ev === 'chainChanged' ? 'chain' : '', last = s.last ||= {};
    if (kind && m.id < (last[kind] || 0)) { save(); return reply(); }
    if (settling) {
      /* The page's own order picks the chain requests name by default, not the wallet's. */
      const e = expiry(q.expiry), n = namespaces(q.namespaces), have = n.eip155!.accounts!.map(a => caip(a)![0]), chain = o.chains.find(c => have.includes(c));
      /* A session with nobody in it, on none of the page's chains, or with no end, is refused whole. */
      const late = !st.pending || st.pending.expiry < secs();
      /* The socket is let go only once the delete has had its chance (2026-12-18f F2). */
      if (late || !chain || !e || e <= secs()) { const told = bye(s); st.session = st.pending = null; early.length = 0; save(); settle(null, new Error(late ? 'the pairing expired' : 'the wallet approved no account on this page\'s chains')); return void told.then(idle); }
      Object.assign(s, { settled: true, expiry: Math.min(e, secs() + WEEK), namespaces: n, peer: metadata(q.controller && q.controller.metadata), chain });
      /* The page is told before the answer goes out, so a relay that fails it cannot leave the approval waiting. */
      /* A store that refuses the record does not stop the wallet being answered. */
      st.pending = null; ends(s); settle(view()); save();
      for (const x of early.splice(0)) await request(topic, x).catch(e => emit('error', e));
      await reply();
    } else if (m.method === 'wc_sessionUpdate') {
      /* An update naming no valid account is ignored, unanswered: applying it would leave a session with nobody in it. */
      const n = namespaces(q.namespaces), have = n.eip155!.accounts!.map(a => caip(a)![0]), chain = have.includes(s.chain!) ? s.chain : o.chains.find(c => have.includes(c));
      /* An update that keeps none of the page's chains would leave requests nowhere to go: ignored too. */
      if (!chain) return;
      /* An update moves the chain too, so an older `chainChanged` cannot move it back. */
      last['accounts'] = m.id; last['chain'] = Math.max(last['chain'] || 0, m.id);
      /* The newest valid list wins, whichever message carried it: an older `accountsChanged` no longer shadows this. */
      /* Both are in place before either is announced, so a listener never sees one without the other. */
      const moved = chain !== s.chain;
      s.namespaces = n; delete s.accounts; s.chain = chain; save(); emit('accounts', accountsOf(s));
      if (moved) emit('chain', chain);
      await reply();
    }
    /* Only later, and never past the protocol's week from now. */
    else if (m.method === 'wc_sessionExtend') { const e = expiry(q.expiry); if (e && e > s.expiry!) { s.expiry = Math.min(e, secs() + WEEK); ends(s); } save(); await reply(); }
    else if (m.method === 'wc_sessionPing') await reply();
    else if (m.method === 'wc_sessionEvent') {
      const ev = q.event || {}, chain = Number.isSafeInteger(ev.data) || /^(0x[0-9a-f]{1,13}|\d{1,15})$/i.test(str(ev.data) || '') ? Number(ev.data) : 0;
      /* MetaMask adds the network it is on to every session and announces it at once, asked for or
         not. Following it would send a testnet page's transactions to mainnet. */
      /* A list an `accountsChanged` gave was for the chain the wallet left, unless it came after the move. */
      if (ev.name === 'chainChanged' && asked(chain) && chainsOf(s).includes(chain)) { move(s, chain, m.id > (last['accounts'] || 0)); last['chain'] = m.id; }
      if (ev.name === 'accountsChanged') {
        /* For the session's own chain only: as CAIP-10 on it, or bare when the event names it. */
        const here = /^eip155:(\d{1,15})$/.exec(str(q.chainId) || ''), bare = !!here && Number(here[1]) === s.chain;
        const a = (Array.isArray(ev.data) ? ev.data : []).map((a: unknown) => { const c = caip(a); return c ? (c[0] === s.chain ? c[1] : '') : bare ? String(a) : ''; }).filter((a: string) => ACCOUNT.test(a)); if (a.length) { last['accounts'] = m.id; s.accounts = a; save(); emit('accounts', accountsOf(s)); } }
      save(); await reply();
    } else if (m.method === 'wc_sessionDelete') { const r = reply().catch(() => {}); drop(); await r; idle(); }
  }
  function settle(session: Session | null, err?: Error): void { const a = approval; approval = null; if (a) { if (err) a.reject(err); else a.resolve(session!); } if (session) emit('session', session); else if (err) emit('error', err); }
  /* A delete is kept, with its key, until the relay takes it, and sent again at each opening: one
     made offline still reaches the wallet once the relay is back (#113). The newest eight. */
  function bye(s: Record_): Promise<void> {
    /* A session refused before it settled has no expiry here; the wallet's may run the protocol's week. */
    st.byes.push({ topic: s.topic, key: s.key, expiry: s.expiry || secs() + WEEK }); if (st.byes.length > 8) st.byes.shift(); save();
    return online().then(farewell).catch(() => {});
  }
  /* One round at a time, so an opening and the disconnect that caused it send each delete once. A
     relay that never takes one leaves it owed, and the socket open for everything else (#138). */
  let bidding: Promise<void> | null = null;
  function farewell(): Promise<void> {
    return bidding ||= (async () => {
      /* Each on its own: one the relay never takes does not hold back those after it, and one owed
         while the round is under way is in it (2026-12-19 F3). */
      const tried = new Set<Bye>();
      for (let b: Bye | undefined; (b = st.byes.find(x => !tried.has(x)));) try {
        tried.add(b);
        if (b.expiry > secs()) await rpc('irn_publish', { topic: b.topic, message: encode(b.key, { id: payloadId(), jsonrpc: '2.0', method: 'wc_sessionDelete', params: { code: 6000, message: 'User disconnected.' } }, random(12)), ttl: 86400, prompt: false, tag: 1112 }, true);
        st.byes = st.byes.filter(x => x !== b); save();
      } catch { /* still owed, and sent again at the next opening */ }
    })().finally(() => { bidding = null; });
  }
  /* A session ends at its expiry by a timer, so reading it never changes it. A timer left over from before an extension finds the session not yet due. */
  const over = (s: Record_) => s.expiry! <= secs();
  const timed = new WeakMap<Record_, number>();
  const ends = (s: Record_) => { if (timed.get(s) === s.expiry) return; timed.set(s, s.expiry!); clock.after(Math.min(Math.max(0, s.expiry! - secs()) * 1000 + 1000, 2147483647), () => { if (timed.get(s) === s.expiry) timed.delete(s); if (st.session === s) { if (over(s)) { drop(); idle(); } else ends(s); } }); };
  /* A move of chain can put another account first, and then that is announced too. */
  function move(s: Record_, chain: number, page?: boolean): void {
    if (s.chain === chain) return;
    /* The list an `accountsChanged` gave was for the chain the wallet was on: where the page moves
       on its own, the namespaces say again who is there. */
    const was = accountsOf(s).join(); s.chain = chain; if (page) delete s.accounts; save(); emit('chain', chain);
    if (accountsOf(s).join() !== was) emit('accounts', accountsOf(s));
  }
  function drop(): void { st.session = null; st.reqs = {}; early.length = 0; save(); waits.forEach(w => w.reject(new Error('the wallet disconnected'))); waits.clear(); emit('disconnect'); }

  /* Read through the check again, since a record may have been stored before there was one. */
  const eip = (s: Record_) => ((s.namespaces && s.namespaces.eip155 && s.namespaces.eip155.accounts) || []).map(caip).filter(a => !!a);
  /* The session's own chain's accounts first, and only those on the page's chains. */
  const accountsOf = (s: Record_) => s.accounts ? [...s.accounts] : [...new Set(eip(s).filter(a => asked(a[0])).sort((a, b) => +(b[0] === s.chain) - +(a[0] === s.chain)).map(a => a[1]))];
  /* Only the page's chains: one the wallet added on its own can be neither switched to nor asked on. */
  const chainsOf = (s: Record_) => [...new Set(eip(s).map(a => a[0]).filter(asked))];
  const live = () => { const s = st.session; return s && s.settled && !over(s) ? s : null; };
  /* A copy throughout: the page may sort or edit what it is given without touching the session. */
  const view = (): Session | null => { const s = live(); return s ? JSON.parse(JSON.stringify({ accounts: accountsOf(s), chains: chainsOf(s), chain: s.chain!, wallet: s.peer || {}, expiry: s.expiry })) : null; };

  return {
    on,
    session: view,
    capabilities: async () => ({ relay: await crypto.available() }),
    async resume() {
      const s = st.session;
      /* A pairing that expired while the page was away takes the session it was waiting on with it. */
      const lapsed = !!st.pending && st.pending.expiry < secs();
      if (lapsed) { st.pending = null; if (s && !s.settled) st.session = null; }
      /* One that ended while the page slept ends as the timer would have ended it, and says so. */
      if (s && s.settled) { if (over(s)) drop(); else ends(s); }
      if (!st.session) st.reqs = {};
      save();
      /* Its timer, which a phone may have held back, no longer matches: whoever waits is told here. */
      if (lapsed) settle(null, new Error('the pairing expired'));
      if (st.session || st.pending) await online();
      /* A delete still owed opens the relay for itself, once, and does not hold the page up. */
      else if (st.byes.length) online().then(farewell).catch(() => {}).then(idle); else idle();
      return view();
    },
    async connect() {
      /* A disconnect while the keys are made withdraws this pairing before it exists. */
      const q = quits;
      await able();
      const key = hex(random(32)), topic = hex(await crypto.sha256(unhex(key))), kp = await crypto.agreementKey(), id = payloadId();
      const expiry = secs() + 300;
      if (q !== quits) throw new Error('the pairing was withdrawn');
      /* Whoever was waiting on the pairing or the session this one replaces is told so. */
      const was = approval; approval = null; if (was) was.reject(new Error('a new pairing was started')); waits.forEach(w => w.reject(new Error('the wallet disconnected'))); waits.clear();
      /* A session this pairing replaces is ended with its wallet, and the page is told, as by `disconnect()`. */
      const ended = live(); if (ended) bye(ended);
      st.pending = { id, topic, key, priv: kp.priv, pub: kp.pub, expiry }; st.session = null; st.reqs = {}; early.length = 0; save();
      if (ended) emit('disconnect');
      const done = new Promise<Session>((resolve, reject) => { approval = { resolve, reject }; });
      done.catch(() => {});
      clock.after(300000, () => { if (st.pending && st.pending.id === id) { st.pending = null; if (st.session && !st.session.settled) st.session = null; save(); settle(null, new Error('the pairing expired')); idle(); } });
      try {
        await online(); await rpc('irn_subscribe', { topic });
        if (!st.pending || st.pending.id !== id) throw new Error('a new pairing was started');
        const chains = o.chains.map(c => 'eip155:' + c);
        await publish(topic, { id, jsonrpc: '2.0', method: 'wc_sessionPropose', params: {
          requiredNamespaces: {}, optionalNamespaces: { eip155: { chains, methods: o.methods || METHODS, events: ['chainChanged', 'accountsChanged'] } },
          relays: [{ protocol: 'irn' }], proposer: { publicKey: kp.pub, metadata: o.metadata }, expiryTimestamp: expiry, pairingTopic: topic,
        } }, 1100, 300, true);
        if (!st.pending || st.pending.id !== id) throw new Error('a new pairing was started');
      } catch (e) {
        /* A pairing that was never offered is withdrawn now, not reported again when it expires. */
        if (st.pending && st.pending.id === id) { st.pending = null; save(); approval = null; }
        /* Nor is the socket kept open for it, with nothing else needing the relay (2026-12-18e F22). */
        idle();
        throw e;
      }
      /* Only a proposal the relay took is one a wallet can answer. */
      if (st.pending && st.pending.id === id) { st.pending.sent = true; save(); }
      return { uri: pairing()!, approval: done };
    },
    pairing,
    links: uri => WALLETS.map(([name, base]) => ({ name, href: base ? base + encodeURIComponent(uri) : uri })),
    wake() { const r = (st.session && st.session.peer && st.session.peer.redirect) || {}; return appLink(r.native) || webLink(r.universal) || null; },
    asking,
    request({ method, params, chain }) {
      const s = live(); if (!s) return Promise.reject(new Error('no wallet connected'));
      if (chain !== undefined && !(asked(chain) && chainsOf(s).includes(chain))) return Promise.reject(new Error('the wallet has not approved chain ' + chain));
      /* Kept past its five minutes, so a late answer still arrives as `result`; only the newest fifty. */
      const id = payloadId();
      /* Read now, as the page passed it, and refused now if it cannot be sent at all. */
      let body: unknown; try { body = JSON.parse(JSON.stringify({ id, jsonrpc: '2.0', method: 'wc_sessionRequest', params: { request: { method, params, expiryTimestamp: secs() + 300 }, chainId: 'eip155:' + (chain === undefined ? s.chain : chain) } })); } catch (e) { return Promise.reject(e); }
      const ids = Object.keys(st.reqs); st.reqs[id] = method;
      if (ids.length > 49) delete st.reqs[ids.sort((a, b) => +a - +b)[0]!];
      save(); told();
      const p = new Promise((resolve, reject) => waits.set(id, { resolve, reject }));
      /* A publish can fail after the relay took the message, so the id stays for a late answer; one
         that failed before it was sent is forgotten. */
      let sent = false;
      /* One the page was already told had failed is not sent late: the page may have asked again. */
      online().then(() => { if (!waits.has(id)) throw new Error('the wallet did not answer'); sent = true; return publish(s.topic, body, 1108, 300, true); }).catch(e => gone(e, sent));
      /* The wallet was given five minutes; so is whoever waits on it. */
      const gone = (e: Error, keep?: boolean) => { const w = waits.get(id); waits.delete(id); if (!keep) delete st.reqs[id]; save(); told(); if (w) w.reject(e); };
      /* The waiter is told at five minutes; the id stays, and `asking()` stops counting it. */
      clock.after(300000, () => gone(new Error('the wallet did not answer'), true));
      return Object.assign(p, { id });
    },
    async switch(chain) {
      const s = live(); if (!s) throw new Error('no wallet connected');
      if (!asked(chain) || !chainsOf(s).includes(chain)) throw new Error('the wallet has not approved chain ' + chain);
      /* A `chainChanged` no newer than what the wallet has already been heard to say cannot undo this. */
      const last = s.last ||= {}; last['chain'] = Math.max(last['chain'] || 0, ...(s.done || []));
      move(s, chain, true);
    },
    close() { closed = true; if (ws) ws.close(); },
    async disconnect() {
      quits++;
      /* A pairing still on offer goes too: its link stops being worth anything to whoever holds it. */
      if (st.pending) { st.pending = null; save(); const a = approval; approval = null; if (a) a.reject(new Error('the pairing was withdrawn')); }
      /* Forgotten at once, and the wallet told after: a tab closed meanwhile does not bring it back.
         `bye` takes the key before `drop` forgets it. */
      const s = st.session;
      if (s) { const told = bye(s); drop(); await told; }
      idle();
    },
  };
}
