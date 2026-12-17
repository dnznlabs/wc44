// One wallet, however it is reached: a wallet in the browser is used directly, any other through
// the relay, by a link on a phone or a code to scan on a desktop.
import { createEmitter, type Emitter } from './emitter.ts';
import { type Ask, type Asked, type Capabilities, composeWalletLink, type LinkEvents, type LinkOptions, type LinkPorts, safeIcon, type Session, type WalletLink } from './link.ts';
import type { BrowserWallet, WalletSource } from './ports.ts';

export interface WalletInfo { id: string; name: string; icon: string | null }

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
function injectedLink({ name, icon, provider }: BrowserWallet, chains: number[], emit: Emitter<WalletEvents>['emit']) {
  let s: Session | null = null, wired = false;
  /* The session always shows the chain the wallet is really on. A browser wallet's request cannot
     name a chain, so off the page's chains it is asked to come back, and until it does only
     `wallet_` methods pass (#51). A refusal is the wallet's answer: the page may ask again. */
  const move = (chain: number) => provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + chain.toString(16) }] });
  const on = (c: unknown) => { const chain = Number(c); if (!s || s.chain === chain || !(chain > 0)) return; s.chain = chain; s.chains = [chain]; emit('chain', chain); if (!chains.includes(chain)) move(chains[0]!).catch(() => {}); };
  async function open(silent: boolean): Promise<Session | null> {
    const accounts = await provider.request({ method: silent ? 'eth_accounts' : 'eth_requestAccounts' }) as string[] | null;
    if (!accounts || !accounts.length) { s = null; return null; }
    const chain = Number(await provider.request({ method: 'eth_chainId' }));
    s = { accounts, chains: [chain], chain, wallet: { name, icons: safeIcon(icon) ? [icon] : [] } };
    /* Only when the user asked to connect: a page that is merely loading raises no prompt. */
    if (!silent && !chains.includes(chain)) move(chains[0]!).catch(() => {});
    if (!wired && provider.on) {
      wired = true;
      provider.on('accountsChanged', v => { const a = v as string[]; if (!s) return; if (!a.length) { s = null; emit('disconnect'); } else { s.accounts = a; emit('accounts', a); } });
      provider.on('chainChanged', on);
    }
    return s;
  }
  return {
    open, session: () => s, wake: () => null, asking: () => 0,
    request: ({ method, params }: Ask): Asked => (!s ? Promise.reject(new Error('no wallet connected'))
      : !chains.includes(s.chain) && !method.startsWith('wallet_') ? Promise.reject(new Error('the wallet is on chain ' + s.chain + ', which this page did not ask for'))
      : provider.request({ method, params })),
    /* A wallet with no `chainChanged` to send is asked where it ended up. */
    async switch(chain: number) {
      if (!s) throw new Error('no wallet connected');
      if (!chains.includes(chain)) throw new Error('this page did not ask for chain ' + chain);
      await move(chain); on(await provider.request({ method: 'eth_chainId' }));
    },
    /* An extension keeps the site connected until its permission is withdrawn. The page is told
       first and the wallet is not waited on: one that is locked may never answer, and one that
       cannot withdraw a permission refuses, and either way forgetting it is all there is. */
    async disconnect() {
      s = null; emit('disconnect');
      provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }).catch(() => {});
    },
  } satisfies Via & { open: unknown };
}

/** The one object a page talks to. `createWallet` in `src/index.ts` is this with a browser's
    adapters filled in. */
export function composeWallet(o: LinkOptions, { store, wallets, ...rest }: WalletPorts): Wallet {
  let rec: { via: string | null; wc: string | null } = { via: null, wc: null };
  try { rec = Object.assign(rec, JSON.parse(store.get() || '{}')); } catch { /* a corrupt record is no record */ }
  const save = () => store.set(JSON.stringify(rec));
  const { on, emit } = createEmitter<WalletEvents>();
  const relay = composeWalletLink(o, { ...rest, store: { get: () => rec.wc, set: v => { rec.wc = v; save(); } } });
  for (const name of ['status', 'accounts', 'chain', 'asking', 'result', 'error'] as const) relay.on(name, v => emit(name, v as never));
  /* A pairing may settle after a reload, when nobody holds its promise; the record still has to say
     which way the wallet is reached. */
  relay.on('session', v => { rec.via = 'relay'; save(); emit('session', v); });
  relay.on('disconnect', () => { if (rec.via === 'relay') { rec.via = null; save(); } emit('disconnect'); });

  let inj: ReturnType<typeof injectedLink> | null = null, resuming: Promise<Session | null> | null = null;
  const list = (): WalletInfo[] => wallets.list().map(({ id, name, icon }) => ({ id, name, icon: safeIcon(icon) ? icon : null }));
  const find = (id: string | null) => wallets.list().find(x => x.id === id);
  const active = (): Via | null => (rec.via === 'relay' ? relay : rec.via ? inj : null);
  wallets.watch(() => emit('wallets', list()));

  return {
    on,
    wallets: list,
    session: () => { const a = active(); return a ? a.session() : null; },
    capabilities: relay.capabilities,
    via: () => rec.via,
    async connect(id) {
      if (id) {
        const d = find(id); if (!d) throw new Error('that wallet is not in this browser');
        inj = injectedLink(d, o.chains, emit);
        const approval = inj.open(false).then(s => { if (!s) throw new Error('the wallet gave no account'); rec.via = id; save(); emit('session', s); return s; });
        approval.catch(() => {});
        return { approval };
      }
      return relay.connect();
    },
    /* Calls made while one is under way share its result, so a wallet in the browser is asked once
       however many parts of a page resume it. */
    resume: () => resuming ||= (async () => {
      if (rec.via === 'relay' || !rec.via) { const s = await relay.resume(); return rec.via ? s : null; }
      /* An extension announces itself a moment after load; give it that moment. */
      for (let i = 0; i < 10 && !find(rec.via); i++) await new Promise<void>(r => rest.clock.after(50, r));
      const d = find(rec.via); if (!d) return null;
      if (!inj) inj = injectedLink(d, o.chains, emit);
      return inj.session() || inj.open(true);
    })().finally(() => { resuming = null; }),
    links: relay.links, pairing: relay.pairing,
    wake: () => { const a = active(); return a ? a.wake() : null; },
    asking: () => { const a = active(); return a ? a.asking() : 0; },
    request(q) { const a = active(); return a ? a.request(q) : Promise.reject(new Error('no wallet connected')); },
    async switch(chain) { const a = active(); if (!a) throw new Error('no wallet connected'); await a.switch(chain); },
    async disconnect() { const a = active(); rec.via = null; save(); if (a) await a.disconnect(); },
    close() { relay.close(); },
  };
}
