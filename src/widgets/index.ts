// The widgets: three custom elements over the `Wallet` a page made with `createWallet()`. A page
// sets each element's `wallet` property and the elements do the rest. Each renders in a shadow
// root, is styled only through `--wc44-*` properties and `::part()`, and shows what a wallet sent
// as text, never as markup. Loading this module defines the elements; `wc44.js` alone defines none.
import { qrSvg } from '../core/qr.ts';
import type { Wallet, WalletEvents } from '../core/wallet.ts';

const css = new CSSStyleSheet();
css.replaceSync(
  ':host{display:block}*{box-sizing:border-box}' +
  '[part=box]{display:grid;gap:var(--wc44-gap,8px);padding:var(--wc44-pad,12px);font:var(--wc44-font,16px/1.45 system-ui,sans-serif);color:var(--wc44-fg,#14181d);background:var(--wc44-bg,#fff);border:1px solid var(--wc44-border,#c9d0d8);border-radius:var(--wc44-radius,8px)}' +
  '[part=label],[part=note],[part=log]{font-size:.8em;color:var(--wc44-muted,#5b6470)}' +
  'button,a[part=link],a[part=wake]{display:flex;align-items:center;justify-content:center;gap:var(--wc44-gap,8px);width:100%;padding:var(--wc44-pad,12px);font:inherit;font-weight:600;text-decoration:none;cursor:pointer;color:var(--wc44-on-accent,#fff);background:var(--wc44-accent,#1f4fd8);border:0;border-radius:var(--wc44-radius,8px)}' +
  '[part=copy],[part=wake],[part=disconnect]{color:var(--wc44-fg,#14181d);background:var(--wc44-bg,#fff);border:1px solid var(--wc44-border,#c9d0d8)}' +
  ':is(button,a):focus-visible{outline:2px solid var(--wc44-fg,#14181d);outline-offset:2px}' +
  '[part=icon]{width:1.5em;height:1.5em;border-radius:var(--wc44-radius,8px)}' +
  '[part=code]{width:100%;max-width:300px;justify-self:center;line-height:0;background:var(--wc44-code,#fff);border-radius:var(--wc44-radius,8px);overflow:hidden}' +
  '[part=row]{display:flex;flex-wrap:wrap;align-items:center;gap:var(--wc44-gap,8px)}' +
  '[part=name],[part=account],[part=log]{overflow-wrap:anywhere}[part=name]{color:inherit}' +
  '[part=log]{margin:0;white-space:pre-wrap;max-height:40vh;overflow:auto}',
);

type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]>;
/* Every piece carries a `part`, which is what a theme reaches it by, and its text goes in as text. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, part: string, text?: string | null, props?: Props<K>, kids: Node[] = []): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.setAttribute('part', part); if (text != null) e.textContent = text; e.append(...kids);
  return Object.assign(e, props);
}

interface Hub { status: string; relay: boolean | null; subs: Set<() => void>; fails: Set<(e: unknown) => void> }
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
    for (const name of ['session', 'accounts', 'chain', 'disconnect', 'wallets'] as const) w.on(name, all);
    w.capabilities().then(c => { made.relay = c.relay; all(); }, all);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
    resume();
  }
  return h;
}

abstract class Base extends HTMLElement {
  #wallet: Wallet | null = null;
  #key = '';
  protected readonly root: ShadowRoot = this.attachShadow({ mode: 'open' });
  constructor() {
    super();
    this.root.adoptedStyleSheets = [css];
  }
  /** The object from `createWallet()`. Nothing is shown until it is set. */
  get wallet(): Wallet | null { return this.#wallet; }
  set wallet(w: Wallet | null) {
    /* A framework may set the same object on every render, and a listener once added stays. */
    if (w === this.#wallet) return;
    this.#wallet = w;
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
  protected paint = (): void => {
    const w = this.#wallet, h = w && hub(w), key = w && h ? JSON.stringify(this.state(w, h)) : '';
    if (key === this.#key) return;
    this.#key = key;
    const kids = w && h ? this.draw(w, h) : [];
    this.root.replaceChildren(...(kids.length ? [el('div', 'box', null, {}, kids)] : []));
  };
  /* Told to the page as an event, and to this wallet's logs and no other wallet's. */
  protected fail = (e: unknown): void => {
    if (this.#wallet) hub(this.#wallet).fails.forEach(f => f(e));
    this.dispatchEvent(new CustomEvent('wc44-error', { detail: e, bubbles: true, composed: true }));
  };
  protected attach(_w: Wallet): void {}
  protected abstract state(w: Wallet, h: Hub): unknown;
  protected abstract draw(w: Wallet, h: Hub): Node[];
}

/** The picker: wallets in this browser, and a phone wallet by QR code, link or copied pairing. It
    shows nothing while a wallet is connected. Fires `wc44-error` when a connection fails. */
class Wc44Connect extends Base {
  #uri: string | null = null;
  protected state(w: Wallet, h: Hub): unknown {
    if (w.session()) this.#uri = null;
    return [!w.session(), w.wallets(), h.relay, this.#uri];
  }
  protected draw(w: Wallet, h: Hub): Node[] {
    if (w.session()) return [];
    const here = w.wallets(), uri = this.#uri, out: Node[] = [];
    if (here.length) out.push(el('span', 'label', 'Wallets in this browser'));
    for (const { id, name, icon } of here) out.push(el('button', 'wallet', null, { onclick: () => { w.connect(id).then(c => c.approval).then(this.paint, this.fail); } }, [...(icon ? [el('img', 'icon', null, { src: icon, alt: '' })] : []), el('span', 'wallet-name', name)]));
    if (h.relay === false) out.push(el('span', 'note', 'This browser cannot reach a wallet on a phone.'));
    if (h.relay && !uri) out.push(el('button', 'pair', 'Connect a wallet on a phone', { onclick: () => { this.#pair(w); } }));
    if (h.relay && uri) {
      /* The code is this library's own SVG text, built from the pairing link and nothing else. */
      out.push(el('span', 'label', 'Scan with a phone wallet'), el('div', 'code', null, { innerHTML: qrSvg(uri) }), el('span', 'label', 'Or, on this phone, open the pairing in'));
      for (const l of w.links(uri)) out.push(el('a', 'link', l.name, { href: l.href }));
      out.push(el('button', 'copy', 'Copy the pairing link', { onclick: () => { navigator.clipboard.writeText(uri).catch(this.fail); } }));
    }
    return out;
  }
  #pair(w: Wallet): void {
    w.connect().then(({ uri, approval }) => {
      this.#uri = uri || null; this.paint();
      /* The button that had the focus is gone; the next control that helps takes it. */
      const copy = this.root.querySelector<HTMLElement>('[part=copy]'); if (copy) copy.focus({ preventScroll: true });
      approval.then(this.paint, e => { this.#uri = null; this.paint(); this.fail(e); });
    }, this.fail);
  }
}

/** The connected wallet: its name, account, chain and relay status, the way back to the wallet for
    an approval, and Disconnect. It shows nothing while no wallet is connected. */
class Wc44Account extends Base {
  protected state(w: Wallet, h: Hub): unknown { return [w.session(), w.via(), w.wake(), h.status]; }
  protected draw(w: Wallet, h: Hub): Node[] {
    const s = w.session();
    if (!s) return [];
    const { name, url, icons } = s.wallet, relay = w.via() === 'relay', wake = w.wake();
    const row = (label: string, ...kids: Node[]) => el('div', 'row', null, {}, [el('span', 'label', label), ...kids]);
    return [
      row('wallet', ...(icons && icons[0] ? [el('img', 'icon', null, { src: icons[0], alt: '' })] : []),
        url ? el('a', 'name', name || 'Wallet', { href: url, target: '_blank', rel: 'noopener noreferrer' }) : el('span', 'name', name || 'Wallet'),
        el('span', 'via', relay ? 'by relay' : 'in this browser')),
      row('account', el('span', 'account', s.accounts[0] || '')),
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
  /** Adds a line, stamped with the time. */
  write(...parts: unknown[]): void {
    this.#lines.unshift(new Date().toISOString().slice(11, 23) + '  ' + parts.join(' '));
    this.#lines.length = Math.min(this.#lines.length, 200); this.#written++;
    this.paint();
  }
  protected override attach(w: Wallet): void {
    /* A log handed another wallet later stops writing for this one. */
    const on = <K extends keyof WalletEvents>(name: K, f: (v: WalletEvents[K]) => void) => w.on(name, v => { if (this.wallet === w) f(v); });
    on('status', s => this.write('relay', s));
    on('session', s => this.write('session', JSON.stringify(s)));
    on('accounts', a => this.write('accounts', a.join(',')));
    on('chain', c => this.write('chain', c));
    on('disconnect', () => this.write('disconnected'));
    on('error', e => this.write('error', e.message));
    on('result', r => this.write('late answer', r.method, r.error ? 'refused: ' + r.error.message : JSON.stringify(r.result)));
    hub(w).fails.add(e => { if (this.wallet === w) this.write('failed', e instanceof Error ? e.message : e); });
  }
  protected state(): unknown { return this.#written; }
  protected draw(): Node[] { return this.#lines.length ? [el('pre', 'log', this.#lines.join('\n'))] : []; }
}

for (const [name, c] of [['wc44-connect', Wc44Connect], ['wc44-account', Wc44Account], ['wc44-log', Wc44Log]] as const) if (!customElements.get(name)) customElements.define(name, c);

export type { Wc44Account, Wc44Connect, Wc44Log };
declare global {
  interface HTMLElementTagNameMap { 'wc44-connect': Wc44Connect; 'wc44-account': Wc44Account; 'wc44-log': Wc44Log }
  interface HTMLElementEventMap { 'wc44-error': CustomEvent<unknown> }
}
