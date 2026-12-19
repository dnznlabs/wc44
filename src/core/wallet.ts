// One wallet, however it is reached: a wallet in the browser is used directly, any other through
// the relay, by a link on a phone or a code to scan on a desktop.
import { createEmitter, type Emitter } from './emitter.ts';
import { type Ask, type Asked, type Capabilities, ACCOUNT, composeWalletLink, type LinkEvents, type LinkOptions, type LinkPorts, type Session, type WalletLink } from './link.ts';
import type { BrowserWallet, Clock, WalletSource } from './ports.ts';

export interface WalletInfo { id: string; name: string; icon: string | null }

/* EIP-6963 gives a browser wallet's icon as a data URI, so one that would be fetched is not shown (#59 F20). */
const inline = (v: unknown): v is string => typeof v === 'string' && /^data:image\//i.test(v);

export interface WalletEvents extends LinkEvents { wallets: WalletInfo[] }

export interface WalletPorts extends LinkPorts { wallets: WalletSource }

export interface Wallet {
  on<K extends keyof WalletEvents>(name: K, f: (v: WalletEvents[K]) => void): void;
  /** Wallets in this browser. More may arrive: listen for `wallets`. */
  wallets(): WalletInfo[];
  session(): Session | null;
  /** `relay` is false where only a wallet in the browser can be used. */
  capabilities(): Promise<Capabilities>;
  /** `'relay'`, a browser wallet's id, or null when nothing is connected. */
  via(): string | null;
  /** With a wallet's `id`, asks that wallet in the browser. With none, starts a relay pairing and
      also returns its `uri`, for links and for a code. `approval` settles either way. */
  connect(id?: string): Promise<{ uri?: string; approval: Promise<Session> }>;
  /** The link of a relay pairing still waiting for its wallet, or null. */
  pairing(): string | null;
  resume(): Promise<Session | null>;
  links: WalletLink['links'];
  wake(): string | null;
  /** How many requests a phone wallet has yet to answer. */
  asking(): number;
  request(q: Ask): Asked;
  /** Moves to another of the chains the page gave. A browser wallet is asked and may refuse; a
      relay session moves at once. The `chain` event says when it has happened. */
  switch(chain: number): Promise<void>;
  disconnect(): Promise<void>;
  close(): void;
}

type Via = Pick<WalletLink, 'session' | 'wake' | 'asking' | 'request' | 'switch' | 'disconnect'>;

/** A wallet the browser itself carries (an extension, or a wallet app's own browser), wrapped to
    look like a link. */
function injectedLink({ name, icon, provider }: BrowserWallet, chains: number[], emit: Emitter<WalletEvents>['emit'], live: () => boolean, clock: Clock, forget: () => void) {
  let s: Session | null = null, wired = 0, heard: string[] | null = null, moved = 0, told = 0;
  /* A locked wallet may never answer, so a question asked with no prompt has fifteen seconds and a
     prompt five minutes. A request is not cut short: its prompt stays open in the wallet, which may
     still sign or send, and an answer thrown away could be a transaction sent twice. */
  const within = <T>(p: Promise<T>, ms: number) => new Promise<T>((ok, no) => { clock.after(ms, () => no(new Error('the wallet did not answer'))); p.then(ok, no); });
  /* A provider that throws instead of rejecting is read as one that rejected. */
  const call = (q: { method: string; params?: unknown }): Promise<unknown> => { try { return Promise.resolve(provider.request(q)); } catch (e) { return Promise.reject(e); } };
  const ask = (method: string, ms = 15000) => within(call({ method }), ms);
  /* A chain as a number, or as the decimal or hex text wallets send, and nothing else coerced into one. */
  const num = (c: unknown) => (Number.isSafeInteger(c) || /^(0x[0-9a-f]{1,13}|\d{1,15})$/i.test(typeof c === 'string' ? c : '') ? Number(c) : 0);
  /* A provider is somebody else's code answering in the page, so what it says is checked as a
     relay wallet's is: an account is an address, a chain a positive whole number. */
  const addresses = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter(a => typeof a === 'string' && ACCOUNT.test(a));
  const SWITCH = 'wallet_switchEthereumChain';
  /* The session shows the chain the wallet last said it is on: the wallet signs, so its word is all
     a page has. A browser wallet's request cannot name a chain, so off the page's chains it is asked
     to come back, once for each chain it goes to until it is back, and until then only a switch or
     an added chain passes (#51). A refusal is the wallet's answer: the page may ask again. */
  const away = new Set<number>();
  const move = (chain: number) => within(call({ method: SWITCH, params: [{ chainId: '0x' + chain.toString(16) }] }), 300000);
  const back = (chain: number) => { if (chains.includes(chain)) away.clear(); else if (!away.has(chain)) { away.add(chain); move(chains[0]!).catch(() => {}); } };
  const on = (c: unknown) => { const chain = num(c); if (!s || !live() || s.chain === chain || !Number.isSafeInteger(chain) || chain < 1) return; s.chain = chain; s.chains = [chain]; emit('chain', chain); back(chain); };
  /* `current` says whether this connect is still the newest: one overtaken commits nothing. */
  async function open(silent: boolean, current: () => boolean = () => true, commit = () => {}): Promise<Session | null> {
    /* Listening before asking, so a change the wallet reports while it is asked is not lost. */
    /* Each listener once, and marked only once it is added: a provider that threw is tried again. */
    if (provider.on) {
      /* An empty list is the wallet withdrawing every account; a list with nothing valid in it is ignored. */
      if (!(wired & 1)) { provider.on('accountsChanged', v => { const a = addresses(v); if (!Array.isArray(v) || (v.length && !a.length)) return; heard = a; if (!s || !live()) return; if (!a.length) { s = null; forget(); emit('disconnect'); } else { s.accounts = a; emit('accounts', [...a]); } }); wired |= 1; }
      if (!(wired & 2)) { provider.on('chainChanged', c => { moved = num(c); told++; on(c); }); wired |= 2; }
    }
    heard = null; moved = 0;
    let accounts = addresses(await (silent ? ask('eth_accounts') : ask('eth_requestAccounts', 300000)));
    /* The answer is newer than what was heard while its prompt was open; what is heard after it is newer still. */
    heard = null; moved = 0;
    let chain = num(await ask('eth_chainId'));
    if (heard) accounts = heard; if (moved) chain = moved;
    if (!current()) throw new Error('another wallet was connected');
    /* A wallet that now gives no account has ended the session it had, and the page is told. */
    if (!accounts.length) { if (s && live()) { s = null; forget(); emit('disconnect'); } s = null; return null; }
    if (!Number.isSafeInteger(chain) || chain < 1) throw new Error('the wallet gave no chain');
    s = { accounts, chains: [chain], chain, wallet: { name, icons: inline(icon) ? [icon] : [] } };
    /* The record names the wallet in the same step, so an event that follows at once is heard. */
    commit();
    /* Only when the user asked to connect: a page that is merely loading raises no prompt. */
    if (!silent) { away.clear(); back(chain); }
    return copy();
  }
  /* The page gets a copy: the guard on requests reads this one. */
  const copy = () => s && { ...s, accounts: [...s.accounts], chains: [...s.chains] };
  return {
    open, session: copy, wake: () => null, asking: () => 0,
    /* A request that names a chain is refused unless the wallet is on it: sent anyway, it would be
       signed for whichever chain the wallet happens to be on. */
    request: ({ method, params, chain }: Ask): Asked => (!s ? Promise.reject(new Error('no wallet connected'))
      : !chains.includes(s.chain) && method !== SWITCH && method !== 'wallet_addEthereumChain' ? Promise.reject(new Error('the wallet is on chain ' + s.chain + ', which this page did not ask for'))
      : chain !== undefined && chain !== s.chain ? Promise.reject(new Error('the wallet is on chain ' + s.chain + ', not ' + chain))
      : call({ method, params })),
    /* A wallet with no `chainChanged` to send is asked where it ended up; a move it reports while
       asked is newer than the answer, as in `open` (2026-12-19 F4). */
    async switch(chain: number) {
      if (!s) throw new Error('no wallet connected');
      if (!chains.includes(chain)) throw new Error('this page did not ask for chain ' + chain);
      await move(chain); const n = told, c = await ask('eth_chainId'); if (n === told) on(c);
    },
    /* An extension keeps the site connected until its permission is withdrawn. The page is told
       first and the wallet is not waited on: one that is locked may never answer, and one that
       cannot withdraw a permission refuses, and either way forgetting it is all there is. */
    async disconnect() {
      s = null; emit('disconnect');
      call({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }).catch(() => {});
    },
  } satisfies Via & { open: unknown };
}

/** The one object a page talks to. `createWallet` in `src/index.ts` is this with a browser's
    adapters filled in. */
export function composeWallet(o: LinkOptions, { store, wallets, ...rest }: WalletPorts): Wallet {
  const rec: { via: string | null; wc: string | null } = { via: null, wc: null };
  /* Only the two fields, each only as text: anything else in the store is no record. */
  try { const v = JSON.parse(store.get() || '{}'); if (typeof v.via == 'string') rec.via = v.via; if (typeof v.wc == 'string') rec.wc = v.wc; } catch { /* a corrupt record is no record */ }
  const { on, emit } = createEmitter<WalletEvents>();
  /* A store that cannot be written loses the record, not the page's events: as in the relay client. */
  let shut = false;
  /* A closed wallet writes nothing, as the relay client does: a newer one may own the record now. */
  const save = () => { if (shut) return; try { store.set(JSON.stringify(rec)); } catch (e) { emit('error', e as Error); } };
  const relay = composeWalletLink(o, { ...rest, store: { get: () => rec.wc, set: v => { rec.wc = v; save(); } } });
  /* While a browser wallet is the way in, the relay has no say: a pairing shown and then left for
     an extension must not become the session when whoever holds its link settles it later. */
  const browser = () => !!rec.via && rec.via !== 'relay';
  for (const name of ['status', 'accounts', 'chain', 'asking', 'result', 'error'] as const) relay.on(name, v => { if (!browser()) emit(name, v as never); });
  /* A pairing may settle after a reload, when nobody holds its promise; the record still has to say
     which way the wallet is reached. */
  relay.on('session', v => { if (browser()) return void relay.disconnect().catch(() => {}); rec.via = 'relay'; save(); emit('session', v); });
  relay.on('disconnect', () => { if (browser()) return; if (rec.via) { rec.via = null; save(); } emit('disconnect'); });

  /* One for each wallet, kept, because a provider's listeners cannot be taken off again; only the
     one the record names is listened to. */
  /* A provider replaced under the same id, a `window.ethereum` a script swapped, gets a link of its
     own at the next connect or resume, and the old one is no longer heard once that link is the way
     in: at the approval, so a refused connect leaves the old one heard (2026-12-18e F26, 2026-12-19 F2). */
  const made = new Map<string, [BrowserWallet['provider'], ReturnType<typeof injectedLink>]>();
  const link = (d: BrowserWallet) => {
    const m = made.get(d.id); if (m && m[0] === d.provider) return m[1];
    const l = injectedLink(d, o.chains, emit, () => rec.via === d.id && inj === l, rest.clock, () => { rec.via = null; save(); });
    made.set(d.id, [d.provider, l]); return l;
  };
  let inj: ReturnType<typeof injectedLink> | null = null, resuming: Promise<Session | null> | null = null, attempt = 0;
  /* An id is also what the record names, so neither the relay's mark nor no id at all is a wallet's. */
  const known = () => wallets.list().filter(x => x.id && x.id !== 'relay');
  const list = (): WalletInfo[] => known().map(({ id, name, icon }) => ({ id, name, icon: inline(icon) ? icon : null }));
  const find = (id: string | null) => known().find(x => x.id === id);
  const active = (): Via | null => (rec.via === 'relay' ? relay : rec.via ? inj : null);
  wallets.watch(() => emit('wallets', list()));
  const session = () => { const a = active(); return a ? a.session() : null; };

  return {
    on,
    wallets: list,
    session,
    capabilities: relay.capabilities,
    /* Named only while there is a session: a wallet that gave no account at the resume connects nothing. */
    via: () => (session() ? rec.via : null),
    async connect(id) {
      if (id) {
        const d = find(id); if (!d) throw new Error('that wallet is not in this browser');
        const l = link(d);
        /* Only an approval changes the way in, and it ends whatever the relay had: a session, or a
           pairing still on offer. Only the newest attempt may: one overtaken by another connect or a
           disconnect while its prompt was open answers nothing. */
        const n = ++attempt;
        const approval = l.open(false, () => n === attempt, () => { inj = l; rec.via = id; save(); }).then(s => { if (!s || !l.session()) throw new Error('the wallet gave no account'); relay.disconnect().catch(() => {}); emit('session', l.session()!); return l.session()!; });
        approval.catch(() => {});
        return { approval };
      }
      /* A relay pairing is the way in now: a browser wallet the record still names would end its session. */
      attempt++; if (browser()) { rec.via = null; save(); emit('disconnect'); } return relay.connect();
    },
    /* Calls made while one is under way share its result, so a wallet in the browser is asked once
       however many parts of a page resume it. */
    resume: () => resuming ||= (async () => {
      if (rec.via === 'relay' || !rec.via) { const s = await relay.resume(); return rec.via ? s : null; }
      /* An extension announces itself a moment after load; give it that moment. */
      for (let i = 0; i < 10 && !find(rec.via); i++) await new Promise<void>(r => rest.clock.after(50, r));
      /* A wallet that no longer announces itself is forgotten, so it cannot stand in a relay session's way. */
      const d = find(rec.via); if (!d) { rec.via = null; save(); return null; }
      const n = attempt, l = inj = link(d), s = l.session() || await l.open(true, () => n === attempt).catch(e => (n === attempt ? Promise.reject(e) : null));
      /* A disconnect or another connect while the wallet was asked has the last word. */
      return n === attempt && rec.via === d.id ? s : null;
    })().finally(() => { resuming = null; }),
    links: relay.links, pairing: relay.pairing,
    wake: () => { const a = active(); return a ? a.wake() : null; },
    asking: () => { const a = active(); return a ? a.asking() : 0; },
    request(q) { const a = active(); return a ? a.request(q) : Promise.reject(new Error('no wallet connected')); },
    async switch(chain) { const a = active(); if (!a) throw new Error('no wallet connected'); await a.switch(chain); },
    /* Started before the record is cleared, so a browser wallet's own `disconnect` is still heard. */
    async disconnect() {
      attempt++; const a = active(), gone = a && a.disconnect(); rec.via = null; save();
      /* A relay pairing still on offer is withdrawn too, so its link connects nobody later. */
      if (a !== relay) relay.disconnect().catch(() => {});
      await gone;
    },
    close() { shut = true; relay.close(); },
  };
}
