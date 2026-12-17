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
  disconnect(): Promise<void>;
  close(): void;
}

type Via = Pick<WalletLink, 'session' | 'wake' | 'asking' | 'request' | 'disconnect'>;

/** A wallet the browser itself carries (an extension, or a wallet app's own browser), wrapped to
    look like a link. */
function injectedLink({ name, icon, provider }: BrowserWallet, emit: Emitter<WalletEvents>['emit']) {
  let s: Session | null = null, wired = false;
  async function open(silent: boolean): Promise<Session | null> {
    const accounts = await provider.request({ method: silent ? 'eth_accounts' : 'eth_requestAccounts' }) as string[] | null;
    if (!accounts || !accounts.length) { s = null; return null; }
    const chain = Number(await provider.request({ method: 'eth_chainId' }));
    s = { accounts, chains: [chain], chain, wallet: { name, icons: safeIcon(icon) ? [icon] : [] } };
    if (!wired && provider.on) {
      wired = true;
      provider.on('accountsChanged', v => { const a = v as string[]; if (!s) return; if (!a.length) { s = null; emit('disconnect'); } else { s.accounts = a; emit('accounts', a); } });
      provider.on('chainChanged', c => { if (!s) return; s.chain = Number(c); s.chains = [s.chain]; emit('chain', s.chain); });
    }
    return s;
  }
  return {
    open, session: () => s, wake: () => null, asking: () => 0,
    request: ({ method, params }: Ask): Asked => (s ? provider.request({ method, params }) : Promise.reject(new Error('no wallet connected'))),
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
        inj = injectedLink(d, emit);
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
      if (!inj) inj = injectedLink(d, emit);
      return inj.session() || inj.open(true);
    })().finally(() => { resuming = null; }),
    links: relay.links, pairing: relay.pairing,
    wake: () => { const a = active(); return a ? a.wake() : null; },
    asking: () => { const a = active(); return a ? a.asking() : 0; },
    request(q) { const a = active(); return a ? a.request(q) : Promise.reject(new Error('no wallet connected')); },
    async disconnect() { const a = active(); rec.via = null; save(); if (a) await a.disconnect(); },
    close() { relay.close(); },
  };
}
