// The widgets: three custom elements over the `Wallet` a page made with `createWallet()`. A page
// sets each element's `wallet` property and the elements do the rest. Each renders in a shadow
// root, is styled only through `--wc44-*` properties and `::part()`, and shows what a wallet sent
// as text, never as markup. Loading this module defines the elements; `wc44.js` alone defines none.
import { qrSvg } from '../core/qr.ts';
import { CSS } from './css.ts';
import type { Wallet, WalletEvents } from '../core/wallet.ts';

const css = new CSSStyleSheet();
css.replaceSync(CSS);

type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]>;
/* Every piece carries a `part`, which is what a theme reaches it by, and its text goes in as text. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, part: string, text?: string | null, props?: Props<K>, kids: Node[] = []): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.setAttribute('part', part); if (text != null) e.textContent = text; e.append(...kids);
  return Object.assign(e, props);
}

/** @internal */
interface Hub { status: string; relay: boolean | null; subs: Set<() => void>; fails: Set<(e: unknown) => void>; tried?: boolean }
/* One set of listeners for each wallet, however many elements show it, because `Wallet.on` cannot
   stop listening. The hub also resumes the wallet's session, when the first element is given it and
   each time the page comes back to the front, which on a phone is the way back from the wallet. */
const hubs = new WeakMap<Wallet, Hub>();
function hub(w: Wallet): Hub {
  let h = hubs.get(w);
  if (!h) {
    const made: Hub = h = { status: 'offline', relay: null, subs: new Set(), fails: new Set() }, all = () => made.subs.forEach(f => f());
    const resume = () => { w.resume().then(all, all); };
    hubs.set(w, made);
    w.on('status', s => { made.status = s; all(); });
    for (const name of ['session', 'accounts', 'chain', 'disconnect', 'wallets', 'asking', 'error'] as const) w.on(name, all);
    w.capabilities().then(c => { made.relay = c.relay; all(); }, all);
    /* A wallet no element shows any more is left alone: the page may have closed it. */
    document.addEventListener('visibilitychange', () => { if (!document.hidden && made.subs.size) resume(); });
    resume();
  }
  return h;
}

abstract class Base extends HTMLElement {
  #wallet: Wallet | null = null;
  #key = '';
  /** @internal */ protected readonly root: ShadowRoot = this.attachShadow({ mode: 'open' });
  constructor() {
    super();
    this.root.adoptedStyleSheets = [css];
  }
  /** The object from `createWallet()`. Nothing is shown until it is set. */
  get wallet(): Wallet | null { return this.#wallet; }
  set wallet(w: Wallet | null) {
    /* A framework may set the same object on every render, and a listener once added stays. */
    if (w === this.#wallet) return;
    /* The wallet it had is let go of, and what is drawn for it is redrawn: its buttons call the old one. */
    if (this.#wallet) hub(this.#wallet).subs.delete(this.paint);
    this.#wallet = w; this.#key = '!';
    if (w) { hub(w).subs.add(this.paint); this.attach(w); }
    this.paint();
  }
  connectedCallback(): void {
    /* A page may set `wallet` before this module has loaded; the value then sits on the element
       itself, in front of the setter. */
    if (Object.hasOwn(this, 'wallet')) { const w = this.wallet; delete (this as { wallet?: unknown }).wallet; this.wallet = w; }
  }
  /* Repaints only when what is shown would differ, so an unrelated event does not take the focus
     from under a keyboard. */
  /** @internal */ protected paint = (): void => {
    const w = this.#wallet, h = w && hub(w), key = w && h ? JSON.stringify(this.state(w, h)) : '';
    if (key === this.#key) return;
    this.#key = key;
    const kids = w && h ? this.draw(w, h) : [];
    this.root.replaceChildren(...(kids.length ? [el('div', 'box', null, {}, kids)] : []));
  };
  /* Told to the page as an event, and to this wallet's logs and no other wallet's. */
  /** @internal */ protected fail = (e: unknown): void => {
    /* The page first: a log that cannot write the value does not stop the event (2026-12-18e F24). */
    this.dispatchEvent(new CustomEvent('wc44-error', { detail: e, bubbles: true, composed: true }));
    if (this.#wallet) hub(this.#wallet).fails.forEach(f => f(e));
  };
  /** @internal */ protected attach(_w: Wallet): void {}
  /** @internal */ protected abstract state(w: Wallet, h: Hub): unknown;
  /** @internal */ protected abstract draw(w: Wallet, h: Hub): Node[];
}

/* A phone or a tablet: there a wallet is an app on the same device, which a link can open. */
const phone = () => matchMedia('(hover:none) and (pointer:coarse)').matches;
/* A rejection may be a value with no text, `Object.create(null)`, which `String()` throws on. */
const text = (v: unknown) => { try { return String(v); } catch { return 'a value with no text'; } };
const COPY = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3v-.5h-8v8H3"/></svg>';

/** The picker: wallets in this browser, and a phone wallet by QR code, with links to wallet apps
    when the page is itself on a phone. It shows nothing while a wallet is connected. Fires
    `wc44-error` when a connection fails. With the attribute `manual` it never starts a pairing
    that was not asked for. */
class Wc44Connect extends Base {
  #seen = false;
  #io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { this.#seen = true; if (this.wallet) this.#auto(this.wallet); } });
  override connectedCallback(): void { super.connectedCallback(); this.#io.observe(this); }
  disconnectedCallback(): void { this.#io.disconnect(); }
  /* The pairing shown is the wallet's own record of one, so a reload shows the same code again. */
  /** @internal */ protected state(w: Wallet, h: Hub): unknown {
    /* A page that has had a session pairs again only when asked: the visitor ended the last one. */
    if (w.session()) h.tried = true;
    return [!w.session(), w.wallets(), h.relay, w.pairing()];
  }
  /* On a phone with no wallet in the browser there is one way to connect, so the pairing starts
     when the picker is first on screen, once: if it fails, the button is there to try again. It
     waits for the resume, because starting a pairing ends a stored session, and leaves alone a
     pairing already offered, which a wallet may be answering at this moment. Once for each wallet,
     not each picker: two would each start one, and one would fail (2026-12-18e F23). */
  #auto(w: Wallet): void {
    const h = hub(w);
    if (h.tried || !this.#seen || !phone() || this.hasAttribute('manual')) return;
    h.tried = true;
    Promise.all([w.resume(), w.capabilities()]).then(([s, c]) => { if (!s && c.relay && !w.pairing() && !w.wallets().length && this.wallet === w) this.#pair(w); }, () => {});
  }
  /** @internal */ protected draw(w: Wallet, h: Hub): Node[] {
    if (w.session()) return [];
    this.#auto(w);
    const here = w.wallets(), uri = w.pairing(), out: Node[] = [];
    if (here.length) out.push(el('span', 'label', 'Wallets in this browser'));
    for (const { id, name, icon } of here) out.push(el('button', 'wallet', null, { onclick: () => { w.connect(id).then(c => c.approval).then(this.paint, this.fail); } }, [...(icon ? [el('img', 'icon', null, { src: icon, alt: '', referrerPolicy: 'no-referrer' })] : []), el('span', 'wallet-name', name)]));
    if (h.relay === false) out.push(el('span', 'note', 'This browser cannot reach a wallet on a phone.'));
    if (h.relay && !uri) out.push(el('button', 'pair', 'Connect a wallet on a phone', { onclick: () => { this.#pair(w, true); } }));
    if (h.relay && uri) {
      /* The code is this library's own SVG text, built from the pairing link and nothing else. */
      out.push(el('span', 'label', 'Scan with a phone wallet'), el('div', 'code', null, { innerHTML: qrSvg(uri) }));
      if (phone()) { out.push(el('span', 'label', 'Or, on this phone, open the pairing in')); for (const l of w.links(uri)) out.push(el('a', 'link', l.name, { href: l.href })); }
      out.push(el('button', 'copy', 'Copy the pairing link', { onclick: () => { Promise.resolve().then(() => navigator.clipboard.writeText(uri)).catch(this.fail); } }));
    }
    return out;
  }
  #pair(w: Wallet, asked?: boolean): void {
    w.connect().then(({ approval }) => {
      /* Every picker for this wallet shows the pairing, not only the one that started it. */
      hub(w).subs.forEach(f => f());
      /* The button that had the focus is gone; the next control that helps takes it. */
      const copy = asked && this.root.querySelector<HTMLElement>('[part=copy]'); if (copy) copy.focus({ preventScroll: true });
      /* A pairing that ends because a browser wallet was connected instead is not a failure. */
      approval.then(this.paint, e => { this.paint(); if (!w.session()) this.fail(e); });
    }, e => { this.paint(); this.fail(e); });
  }
}

/** The connected wallet: its name, account (shortened, with a button that copies all of it), chain
    and relay status, the way back to the wallet while it has a request to approve, and Disconnect.
    It shows nothing while no wallet is connected. */
class Wc44Account extends Base {
  /** @internal */ protected state(w: Wallet, h: Hub): unknown { return [w.session(), w.via(), w.wake(), w.asking(), h.status]; }
  /** @internal */ protected draw(w: Wallet, h: Hub): Node[] {
    const s = w.session();
    if (!s) return [];
    const { name, url, icons } = s.wallet, relay = w.via() === 'relay', wake = w.asking() && w.wake(), a = s.accounts[0] || '';
    const copy = el('button', 'copy-account', null, { innerHTML: COPY, title: 'Copy the account', ariaLabel: 'Copy the account', onclick: () => {
      /* Outside a secure context there is no clipboard, and that is an error the page hears too. */
      Promise.resolve().then(() => navigator.clipboard.writeText(a)).then(() => { copy.dataset['ok'] = ''; setTimeout(() => { delete copy.dataset['ok']; }, 1200); }, this.fail);
    } });
    const row = (label: string, ...kids: Node[]) => el('div', 'row', null, {}, [el('span', 'label', label), ...kids]);
    return [
      row('wallet', ...(icons && icons[0] ? [el('img', 'icon', null, { src: icons[0], alt: '', referrerPolicy: 'no-referrer' })] : []),
        url ? el('a', 'name', name || 'Wallet', { href: url, target: '_blank', rel: 'noopener noreferrer' }) : el('span', 'name', name || 'Wallet'),
        el('span', 'via', relay ? 'by relay' : 'in this browser')),
      row('account', copy, el('span', 'account', a && a.slice(0, 6) + '…' + a.slice(-4), { title: a })),
      row('chain', el('span', 'chain', String(s.chain))),
      ...(relay ? [row('relay', el('span', 'status', h.status))] : []),
      ...(wake ? [el('a', 'wake', 'Open the wallet to approve', { href: wake })] : []),
      el('button', 'disconnect', 'Disconnect', { onclick: () => { w.disconnect().then(this.paint, this.fail); } }),
    ];
  }
}

/** A running log of what the wallet says, newest first. A page may leave it out, and may add lines
    of its own with `write()`. */
class Wc44Log extends Base {
  #lines: string[] = [];
  #written = 0;
  #had = new WeakSet<Wallet>();
  /** Adds a line, stamped with the time. */
  write(...parts: unknown[]): void {
    /* One entry is one line: a wallet's or a relay's text cannot draw another. */
    this.#lines.unshift(new Date().toISOString().slice(11, 23) + '  ' + parts.join(' ').replace(/[\r\n\u2028\u2029]+/g, ' '));
    this.#lines.length = Math.min(this.#lines.length, 200); this.#written++;
    this.paint();
  }
  /** @internal */ protected override attach(w: Wallet): void {
    /* A log given a wallet it has had before is already listening to it. */
    if (this.#had.has(w)) return;
    this.#had.add(w);
    /* A log handed another wallet later stops writing for this one. */
    const on = <K extends keyof WalletEvents>(name: K, f: (v: WalletEvents[K]) => void) => w.on(name, v => { if (this.wallet === w) f(v); });
    on('status', s => this.write('relay', s));
    on('session', s => this.write('session', JSON.stringify(s)));
    on('accounts', a => this.write('accounts', a.join(',')));
    on('chain', c => this.write('chain', c));
    on('disconnect', () => this.write('disconnected'));
    on('error', e => this.write('error', e.message));
    on('result', r => this.write('late answer', r.method, r.error ? 'refused: ' + r.error.message : JSON.stringify(r.result)));
    hub(w).fails.add(e => { if (this.wallet === w) this.write('failed', e instanceof Error ? e.message : text(e)); });
  }
  /** @internal */ protected state(): unknown { return this.#written; }
  /** @internal */ protected draw(): Node[] { return this.#lines.length ? [el('pre', 'log', this.#lines.join('\n'))] : []; }
}

for (const [name, c] of [['wc44-connect', Wc44Connect], ['wc44-account', Wc44Account], ['wc44-log', Wc44Log]] as const) if (!customElements.get(name)) customElements.define(name, c);

export type { Wc44Account, Wc44Connect, Wc44Log };
declare global {
  interface HTMLElementTagNameMap { 'wc44-connect': Wc44Connect; 'wc44-account': Wc44Account; 'wc44-log': Wc44Log }
  interface HTMLElementEventMap { 'wc44-error': CustomEvent<unknown> }
}
