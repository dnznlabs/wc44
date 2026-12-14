/* SPIKE. A WalletConnect v2 dapp client in one file with no dependencies: connect to a wallet app
   from an ordinary browser, read its accounts, ask it to send a transaction. It speaks the relay's
   JSON-RPC over one WebSocket and nothing else; a page that uses it contacts the relay host only.

   What it leans on: WebCrypto's Ed25519 and X25519 (Safari 17, Chrome 137, Firefox 130), HKDF and
   SHA-256. ChaCha20-Poly1305 is not in WebCrypto, so it is written out below.

   Ports, all optional: `store` ({ get, set } of one string), `WebSocket`, `now`. */

const te = new TextEncoder(), td = new TextDecoder();
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16));
const b64 = b => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64url = b => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const sha256 = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b));

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(b) {
  let n = 0n, s = ''; for (const x of b) n = (n << 8n) | BigInt(x);
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x) break; s = '1' + s; }
  return s;
}

/* ---- ChaCha20-Poly1305 (RFC 8439), no associated data ------------------------------------------ */
const rotl = (v, n) => (v << n) | (v >>> (32 - n));
function chachaBlock(key, nonce, counter) {
  const kv = new DataView(key.buffer, key.byteOffset, 32), nv = new DataView(nonce.buffer, nonce.byteOffset, 12);
  const s = new Uint32Array(16);
  s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
  for (let i = 0; i < 8; i++) s[4 + i] = kv.getUint32(i * 4, true);
  s[12] = counter; for (let i = 0; i < 3; i++) s[13 + i] = nv.getUint32(i * 4, true);
  const x = s.slice();
  const qr = (a, b, c, d) => {
    x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 16); x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 12);
    x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 8); x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 7);
  };
  for (let i = 0; i < 10; i++) { qr(0, 4, 8, 12); qr(1, 5, 9, 13); qr(2, 6, 10, 14); qr(3, 7, 11, 15); qr(0, 5, 10, 15); qr(1, 6, 11, 12); qr(2, 7, 8, 13); qr(3, 4, 9, 14); }
  const out = new Uint8Array(64), ov = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) ov.setUint32(i * 4, (x[i] + s[i]) >>> 0, true);
  return out;
}
function chachaXor(key, nonce, data) {
  const out = new Uint8Array(data.length);
  for (let i = 0, c = 1; i < data.length; i += 64, c++) { const k = chachaBlock(key, nonce, c); for (let j = 0; j < 64 && i + j < data.length; j++) out[i + j] = data[i + j] ^ k[j]; }
  return out;
}
function poly1305(key, msg) {
  const le = b => { let v = 0n; for (let i = b.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]); return v; };
  const r = le(key.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, s = le(key.subarray(16, 32)), P = (1n << 130n) - 5n;
  let a = 0n;
  for (let i = 0; i < msg.length; i += 16) { const c = msg.subarray(i, i + 16); a = ((a + le(c) + (1n << BigInt(8 * c.length))) * r) % P; }
  a = (a + s) & ((1n << 128n) - 1n);
  const out = new Uint8Array(16); for (let i = 0; i < 16; i++) { out[i] = Number(a & 0xffn); a >>= 8n; }
  return out;
}
function tag(key, nonce, ct) {
  const lens = new Uint8Array(16); new DataView(lens.buffer).setUint32(8, ct.length, true);
  return poly1305(chachaBlock(key, nonce, 0).subarray(0, 32), cat(ct, new Uint8Array((16 - ct.length % 16) % 16), lens));
}
function seal(key, nonce, plain) { const ct = chachaXor(key, nonce, plain); return cat(ct, tag(key, nonce, ct)); }
function open(key, nonce, sealed) {
  if (sealed.length < 16) throw new Error('short message');
  const ct = sealed.subarray(0, sealed.length - 16), want = sealed.subarray(sealed.length - 16), got = tag(key, nonce, ct);
  let d = 0; for (let i = 0; i < 16; i++) d |= want[i] ^ got[i];
  if (d) throw new Error('bad tag');
  return chachaXor(key, nonce, ct);
}

/* The protocol's type-0 envelope: one zero byte, the nonce, the sealed JSON, as base64. A type-1
   envelope carries the sender's public key after the type byte; a wallet may answer with one. */
function encode(symKey, obj) { const iv = rand(12); return b64(cat(new Uint8Array([0]), iv, seal(unhex(symKey), iv, te.encode(JSON.stringify(obj))))); }
function decode(symKey, text) {
  const b = unb64(text), at = b[0] === 1 ? 33 : 1;
  return JSON.parse(td.decode(open(unhex(symKey), b.subarray(at, at + 12), b.subarray(at + 12))));
}

/* ---- keys --------------------------------------------------------------------------------------- */
async function x25519New() {
  const k = await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
  return { pub: hex(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), priv: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey))) };
}
/** The session key two X25519 keys agree on: HKDF-SHA256 of the shared secret, no salt, no info. */
async function sessionKey(priv, peerPub) {
  const mine = await crypto.subtle.importKey('pkcs8', unb64(priv), { name: 'X25519' }, false, ['deriveBits']);
  const theirs = await crypto.subtle.importKey('raw', unhex(peerPub), { name: 'X25519' }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: theirs }, mine, 256);
  const ikm = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new Uint8Array(0) }, ikm, 256)));
}
/** The relay's sign-in: a one-day JWT signed by this client's Ed25519 key, named as a did:key. The
    key is kept (`rk`), because the relay knows a client by it and never hands a client its own
    messages back; a new key on every load would. */
async function relayKey() {
  const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign']);
  return { pub: b64(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), priv: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey))) };
}
async function relayJwt(rk, aud, now) {
  const key = await crypto.subtle.importKey('pkcs8', unb64(rk.priv), { name: 'Ed25519' }, false, ['sign']);
  const iat = Math.floor(now() / 1000), part = o => b64url(te.encode(JSON.stringify(o)));
  const body = part({ alg: 'EdDSA', typ: 'JWT' }) + '.' + part({ iss: 'did:key:z' + base58(cat(new Uint8Array([0xed, 0x01]), unb64(rk.pub))), sub: hex(rand(32)), aud, iat, exp: iat + 86400 });
  return body + '.' + b64url(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, te.encode(body))));
}

/* Wallet-to-dapp requests this client answers, with the tag and lifetime of each answer. Anything
   else arriving as a request is ignored, which is also how its own messages are dropped when a
   relay hands them back. */
const INBOUND = { wc_sessionSettle: [1103, 300], wc_sessionUpdate: [1105, 86400], wc_sessionExtend: [1107, 86400], wc_sessionEvent: [1111, 300], wc_sessionDelete: [1113, 86400], wc_sessionPing: [1115, 86400] };
const METHODS = ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4', 'wallet_switchEthereumChain', 'wallet_addEthereumChain'];
const WALLETS = [
  ['MetaMask', 'https://metamask.app.link/wc?uri='], ['Trust', 'https://link.trustwallet.com/wc?uri='],
  ['Rainbow', 'https://rnbwapp.com/wc?uri='], ['Coinbase', 'https://go.cb-w.com/wc?uri='], ['Any wallet', ''],
];

/** A dapp's connection to one wallet. `o`: `projectId`, `metadata` ({ name, description, url,
    icons }), `chains` (numbers; the first is the default), and optionally `relayUrl`, `store`,
    `WebSocket`, `now`, `methods`. */
export function createWalletLink(o) {
  const relayUrl = o.relayUrl || 'wss://relay.walletconnect.org', WS = o.WebSocket || WebSocket, now = o.now || Date.now;
  const mem = {}, store = o.store || { get: () => mem.v || null, set: v => { mem.v = v; } };
  const listeners = {}, emit = (name, v) => (listeners[name] || []).forEach(f => f(v));
  /* Everything that has to outlive a reload, because a phone may reload the page while the wallet
     app is in front: the proposal in flight, the session, and the ids of requests still open. */
  let st = { rk: null, pending: null, session: null, reqs: {} };
  try { st = Object.assign(st, JSON.parse(store.get() || '{}')); } catch (e) { /* a corrupt record is no record */ }
  const save = () => store.set(JSON.stringify(st));

  let ws = null, opening = null, rid = 0, seq = 0, closed = false;
  const calls = new Map(), waits = new Map(), seen = new Set();
  let approval = null;

  const keys = () => { const k = {}; if (st.pending) k[st.pending.topic] = st.pending.key; if (st.session) k[st.session.topic] = st.session.key; return k; };
  const payloadId = () => now() * 1000 + (seq++ % 1000);

  function rpc(method, params) {
    return new Promise((resolve, reject) => { const id = String(now() * 1000000 + (rid++ % 1000000)); calls.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, jsonrpc: '2.0', method, params })); });
  }
  /** One open socket, subscribed to every topic there is a key for. Opening again after a drop is
      how a page catches up: the relay holds what was published while nobody was listening. */
  function online() {
    if (ws && ws.readyState === 1) return Promise.resolve();
    if (opening) return opening;
    opening = (async () => {
      if (!st.rk) { st.rk = await relayKey(); save(); }
      const jwt = await relayJwt(st.rk, relayUrl, now);
      const sock = new WS(relayUrl + '/?auth=' + jwt + '&projectId=' + encodeURIComponent(o.projectId) + '&ua=' + encodeURIComponent(o.ua || 'wc-2/js-2.26.1/browser/walletlink'));
      await new Promise((resolve, reject) => { sock.onopen = resolve; sock.onerror = () => reject(new Error('relay unreachable')); sock.onclose = e => reject(new Error('relay refused the connection' + (e && e.reason ? ': ' + e.reason : ''))); });
      ws = sock;
      sock.onmessage = e => inbound(JSON.parse(e.data));
      sock.onclose = () => {
        if (ws === sock) ws = null; calls.forEach(c => c.reject(new Error('relay connection lost'))); calls.clear(); emit('status', 'offline');
        /* A phone drops the socket while the wallet app is in front. Whoever is still waiting on
           the wallet is not told it failed: the socket is reopened and the relay hands over what
           it held. */
        if (!closed && (waits.size || st.pending)) setTimeout(() => { if (!closed) online().catch(() => {}); }, o.retryMs || 1000);
      };
      const topics = Object.keys(keys());
      if (topics.length) {
        await rpc('irn_batchSubscribe', { topics });
        const got = await rpc('irn_batchFetchMessages', { topics }).catch(() => null);
        for (const m of (got && got.messages) || []) await message(m.topic, m.message);
      }
      emit('status', 'online');
    })().finally(() => { opening = null; });
    return opening;
  }
  async function publish(topic, obj, tagNo, ttl, prompt) {
    await online();
    await rpc('irn_publish', { topic, message: encode(keys()[topic], obj), ttl, prompt: !!prompt, tag: tagNo });
  }

  function inbound(p) {
    if (p.method === 'irn_subscription') {
      ws.send(JSON.stringify({ id: p.id, jsonrpc: '2.0', result: true }));
      message(p.params.data.topic, p.params.data.message).catch(e => emit('error', e));
    } else if (calls.has(String(p.id))) {
      const c = calls.get(String(p.id)); calls.delete(String(p.id));
      if (p.error) c.reject(new Error(p.error.message || 'relay error')); else c.resolve(p.result);
    }
  }

  async function message(topic, text) {
    const key = keys()[topic]; if (!key) return;
    /* A relay may deliver a message twice, once live and once from the fetch after a reconnect. */
    const mark = topic.slice(0, 8) + text.slice(-24); if (seen.has(mark)) return; seen.add(mark);
    let m; try { m = decode(key, text); } catch (e) { emit('error', e); return; }
    if (m.method) return request(topic, m);
    if (st.pending && topic === st.pending.topic && m.id === st.pending.id) return proposed(m);
    if (st.session && topic === st.session.topic && st.reqs[m.id]) {
      const method = st.reqs[m.id]; delete st.reqs[m.id]; save();
      const w = waits.get(m.id); waits.delete(m.id);
      const err = m.error ? Object.assign(new Error(m.error.message || 'the wallet refused'), { code: m.error.code }) : null;
      if (w) { if (err) w.reject(err); else w.resolve(m.result); }
      /* With no waiter the page was reloaded while the wallet had the request, so the answer is
         an event and the page decides what it meant. */
      else emit('result', { id: m.id, method, result: m.result, error: err });
    }
  }

  /** The wallet's answer to the proposal: its public key, which fixes the session's key and topic. */
  async function proposed(m) {
    const p = st.pending;
    if (m.error) { st.pending = null; save(); return settle(null, Object.assign(new Error(m.error.message || 'the wallet declined'), { code: m.error.code })); }
    if (p.session) return;
    const key = await sessionKey(p.priv, m.result.responderPublicKey), topic = hex(await sha256(unhex(key)));
    p.session = { topic, key }; save();
    /* The settle request arrives on the session's topic, which only now has a name. */
    st.session = { topic, key, settled: false }; save();
    await online(); await rpc('irn_subscribe', { topic });
  }

  async function request(topic, m) {
    const spec = INBOUND[m.method]; if (!spec || !st.session || topic !== st.session.topic) return;
    const s = st.session, reply = () => publish(topic, { id: m.id, jsonrpc: '2.0', result: true }, spec[0], spec[1]);
    if (m.method === 'wc_sessionSettle') {
      Object.assign(s, { settled: true, expiry: m.params.expiry, namespaces: m.params.namespaces, peer: m.params.controller.metadata });
      s.chain = s.chain || chainsOf(s)[0] || o.chains[0];
      st.pending = null; save(); await reply(); settle(view());
    } else if (m.method === 'wc_sessionUpdate') { s.namespaces = m.params.namespaces; save(); await reply(); emit('accounts', accountsOf(s)); }
    else if (m.method === 'wc_sessionExtend') { s.expiry = m.params.expiry; save(); await reply(); }
    else if (m.method === 'wc_sessionPing') await reply();
    else if (m.method === 'wc_sessionEvent') {
      const ev = m.params.event || {};
      if (ev.name === 'chainChanged') { s.chain = Number(ev.data); save(); emit('chain', s.chain); }
      if (ev.name === 'accountsChanged') { s.accounts = (ev.data || []).map(a => String(a).split(':').pop()); save(); emit('accounts', accountsOf(s)); }
      await reply();
    } else if (m.method === 'wc_sessionDelete') { await reply().catch(() => {}); drop(); }
  }
  function settle(session, err) { const a = approval; approval = null; if (a) { if (err) a.reject(err); else a.resolve(session); } if (session) emit('session', session); else if (err) emit('error', err); }
  function drop() { st.session = null; st.reqs = {}; save(); waits.forEach(w => w.reject(new Error('the wallet disconnected'))); waits.clear(); emit('disconnect'); }

  const eip = s => (s.namespaces && s.namespaces.eip155 && s.namespaces.eip155.accounts) || [];
  const accountsOf = s => s.accounts || [...new Set(eip(s).map(a => a.split(':')[2]))];
  const chainsOf = s => [...new Set(eip(s).map(a => Number(a.split(':')[1])))];
  const view = () => { const s = st.session; return s && s.settled ? { accounts: accountsOf(s), chains: chainsOf(s), chain: s.chain, wallet: s.peer || {}, expiry: s.expiry } : null; };

  return {
    on(name, f) { (listeners[name] = listeners[name] || []).push(f); },
    session: view,
    /** Picks up whatever a reload interrupted. Call once at load and again when the page becomes
        visible; resolves to the session, or null. */
    async resume() {
      const t = Math.floor(now() / 1000);
      if (st.session && st.session.expiry && st.session.expiry < t) st.session = null;
      if (st.pending && st.pending.expiry < t) st.pending = null;
      save();
      if (st.session || st.pending) await online();
      return view();
    },
    /** Starts a pairing. `uri` is what the wallet is given; `approval` settles when it answers. */
    async connect() {
      const key = hex(rand(32)), topic = hex(await sha256(unhex(key))), kp = await x25519New(), id = payloadId();
      const expiry = Math.floor(now() / 1000) + 300;
      st.pending = { id, topic, key, priv: kp.priv, pub: kp.pub, expiry }; st.session = null; st.reqs = {}; save();
      const done = new Promise((resolve, reject) => { approval = { resolve, reject }; });
      done.catch(() => {});
      await online(); await rpc('irn_subscribe', { topic });
      const chains = o.chains.map(c => 'eip155:' + c);
      await publish(topic, { id, jsonrpc: '2.0', method: 'wc_sessionPropose', params: {
        requiredNamespaces: {}, optionalNamespaces: { eip155: { chains, methods: o.methods || METHODS, events: ['chainChanged', 'accountsChanged'] } },
        relays: [{ protocol: 'irn' }], proposer: { publicKey: kp.pub, metadata: o.metadata }, expiryTimestamp: expiry, pairingTopic: topic,
      } }, 1100, 300, true);
      return { uri: 'wc:' + topic + '@2?expiryTimestamp=' + expiry + '&relay-protocol=irn&symKey=' + key, approval: done };
    },
    /** One link per well-known wallet that hands it the pairing; the last is the bare `wc:` URI. */
    links: uri => WALLETS.map(([name, base]) => ({ name, href: base ? base + encodeURIComponent(uri) : uri })),
    /** Where to send the player so the wallet comes to the front for an approval, if it said. */
    wake() { const r = (st.session && st.session.peer && st.session.peer.redirect) || {}; return r.universal || r.native || null; },
    /** Asks the wallet to do something and resolves with its answer. `id` is on the returned
        promise so a page can match a `result` event after a reload. */
    request({ method, params, chain }) {
      const s = st.session; if (!s || !s.settled) return Promise.reject(new Error('no wallet connected'));
      const id = payloadId(); st.reqs[id] = method; save();
      const p = new Promise((resolve, reject) => waits.set(id, { resolve, reject }));
      publish(s.topic, { id, jsonrpc: '2.0', method: 'wc_sessionRequest', params: { request: { method, params, expiryTimestamp: Math.floor(now() / 1000) + 300 }, chainId: 'eip155:' + (chain || s.chain) } }, 1108, 300, true)
        .catch(e => { delete st.reqs[id]; save(); const w = waits.get(id); waits.delete(id); if (w) w.reject(e); });
      return Object.assign(p, { id });
    },
    /** Stops this client without ending the session: the stored record still resumes it. */
    close() { closed = true; if (ws) ws.close(); },
    async disconnect() {
      const s = st.session; if (!s) return;
      await publish(s.topic, { id: payloadId(), jsonrpc: '2.0', method: 'wc_sessionDelete', params: { code: 6000, message: 'User disconnected.' } }, 1112, 86400).catch(() => {});
      drop();
    },
  };
}

/* ---- one wallet, however it is reached ----------------------------------------------------------- */

/** A wallet the browser itself carries (an extension, or a wallet app's own browser), wrapped to
    look like a link. `info` is its EIP-6963 announcement. */
function injectedLink(info, provider, emit) {
  let s = null, wired = false;
  async function open(silent) {
    const accounts = await provider.request({ method: silent ? 'eth_accounts' : 'eth_requestAccounts' });
    if (!accounts || !accounts.length) { s = null; return null; }
    const chain = Number(await provider.request({ method: 'eth_chainId' }));
    s = { accounts, chains: [chain], chain, wallet: { name: info.name, icons: info.icon ? [info.icon] : [] } };
    if (!wired && provider.on) {
      wired = true;
      provider.on('accountsChanged', a => { if (!s) return; if (!a.length) { s = null; emit('disconnect'); } else { s.accounts = a; emit('accounts', a); } });
      provider.on('chainChanged', c => { if (!s) return; s.chain = Number(c); s.chains = [s.chain]; emit('chain', s.chain); });
    }
    return s;
  }
  return {
    open, session: () => s, wake: () => null, close() {},
    request: ({ method, params }) => (s ? provider.request({ method, params }) : Promise.reject(new Error('no wallet connected'))),
    /* An extension has no session to end from the page's side; forgetting it is all there is. */
    async disconnect() { s = null; emit('disconnect'); },
  };
}

/** The one object a page talks to. A wallet in the browser is used directly; any other wallet is
    reached through the relay, by a link on a phone or a code to scan on a desktop. Takes what
    `createWalletLink` takes. */
export function createWallet(o) {
  const mem = {}, base = o.store || { get: () => mem.v || null, set: v => { mem.v = v; } };
  let rec = { via: null, wc: null };
  try { rec = Object.assign(rec, JSON.parse(base.get() || '{}')); } catch (e) { /* a corrupt record is no record */ }
  const save = () => base.set(JSON.stringify(rec));
  const listeners = {}, emit = (name, v) => (listeners[name] || []).forEach(f => f(v));
  const relay = createWalletLink(Object.assign({}, o, { store: { get: () => rec.wc, set: v => { rec.wc = v; save(); } } }));
  for (const name of ['status', 'accounts', 'chain', 'result', 'error']) relay.on(name, v => emit(name, v));
  /* A pairing may settle after a reload, when nobody holds its promise; the record still has to say
     which way the wallet is reached. */
  relay.on('session', v => { rec.via = 'relay'; save(); emit('session', v); });
  relay.on('disconnect', () => { if (rec.via === 'relay') { rec.via = null; save(); } emit('disconnect'); });

  /* EIP-6963: each wallet in the browser announces itself when asked, so two extensions do not
     fight over one global. The old global is kept as a last entry for a wallet that predates it. */
  const found = new Map(); let inj = null;
  const g = typeof window !== 'undefined' ? window : null;
  if (g) {
    g.addEventListener('eip6963:announceProvider', e => { const d = e.detail || {}; if (d.info && d.provider && !found.has(d.info.rdns)) { found.set(d.info.rdns, d); emit('wallets', list()); } });
  }
  const legacy = () => (g && g.ethereum && !found.size ? [{ info: { rdns: 'injected', name: 'Browser wallet' }, provider: g.ethereum }] : []);
  const all = () => [...found.values(), ...legacy()];
  const list = () => all().map(d => ({ id: d.info.rdns, name: d.info.name, icon: d.info.icon || null }));
  const active = () => (rec.via === 'relay' ? relay : rec.via ? inj : null);
  /* Asked only now: a wallet answers during the call itself, and the answer reads `list`. */
  if (g) g.dispatchEvent(new Event('eip6963:requestProvider'));

  return {
    on(name, f) { (listeners[name] = listeners[name] || []).push(f); },
    /** Wallets in this browser, as `{ id, name, icon }`. More may arrive: listen for `wallets`. */
    wallets: list,
    session: () => { const a = active(); return a ? a.session() : null; },
    via: () => rec.via,
    /** With a wallet's `id`, asks that wallet in the browser. With none, starts a relay pairing and
        also returns its `uri`, for links and for a code. `approval` settles either way. */
    async connect(id) {
      if (id) {
        const d = all().find(x => x.info.rdns === id); if (!d) throw new Error('that wallet is not in this browser');
        inj = injectedLink(d.info, d.provider, emit);
        const approval = inj.open(false).then(s => { if (!s) throw new Error('the wallet gave no account'); rec.via = id; save(); emit('session', s); return s; });
        approval.catch(() => {});
        return { approval };
      }
      const r = await relay.connect();
      return { uri: r.uri, approval: r.approval };
    },
    async resume() {
      if (rec.via === 'relay' || !rec.via) { const s = await relay.resume(); return rec.via ? s : null; }
      /* An extension announces itself a moment after load; give it that moment. */
      for (let i = 0; i < 10 && !all().some(x => x.info.rdns === rec.via); i++) await new Promise(r => setTimeout(r, 50));
      const d = all().find(x => x.info.rdns === rec.via); if (!d) return null;
      if (!inj) inj = injectedLink(d.info, d.provider, emit);
      return inj.session() || inj.open(true);
    },
    links: relay.links,
    wake: () => { const a = active(); return a ? a.wake() : null; },
    request(q) { const a = active(); return a ? a.request(q) : Promise.reject(new Error('no wallet connected')); },
    async disconnect() { const a = active(); rec.via = null; save(); if (a) await a.disconnect(); },
    close() { relay.close(); },
  };
}

export const _internals = { seal, open, encode, decode, sessionKey, x25519New, relayKey, relayJwt, base58, hex, unhex };
