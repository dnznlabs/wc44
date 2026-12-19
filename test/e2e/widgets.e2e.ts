/* The widgets on a blank page: three elements, one script that hands each the wallet, and nothing
   else. A stubbed wallet in the browser is connected by keyboard; the official client pairs over
   the stand-in relay, is resumed after a reload and disconnects from its own side; and a wallet
   whose metadata is hostile is shown as text. Runs on the packed library. */
import assert from 'node:assert/strict';
import { SignClient } from '@walletconnect/sign-client';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, type Page } from 'playwright-core';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { startRelay } from '../relay.ts';

const PORT = 18560, WEB = 18561, ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', ICON = 'https://wallet.example/i.png', SHORT = ADDR.slice(0, 6) + '…' + ADDR.slice(-4);
const HOSTILE = '<img src=x onerror=alert(1)><b>Bold</b> & co';
const relay = startRelay(PORT);
const lib = (name: string) => readFile(new URL('../../node_modules/@dnzn/wc44/lib/' + name, import.meta.url));
const files: { [path: string]: Buffer } = { '/wc44.js': await lib('wc44.js'), '/qr.js': await lib('qr.js'), '/widgets.js': await lib('widgets.js'), '/themes/dev.css': await lib('themes/dev.css'), '/themes/light.css': await lib('themes/light.css') };
const THEMES = ['dev', 'light'];
const PAGE = `<!doctype html><title>widgets</title><body><wc44-connect></wc44-connect><wc44-account></wc44-account><wc44-log></wc44-log>
<script type="module">
import { createLocalStore, createWallet } from '/wc44.js';
import '/widgets.js';
const wallet = createWallet({ projectId: 'test', relayUrl: new URLSearchParams(location.search).get('relay'), chains: [11155111], metadata: { name: 'widgets page' }, store: createLocalStore('wc44') });
for (const e of document.querySelectorAll('wc44-connect,wc44-account,wc44-log')) e.wallet = wallet;
</script>`;
const host = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname, file = files[path];
  /* A theme is one stylesheet in front of the same page: `/dev` and `/light` change no markup. */
  const theme = THEMES.find(t => path === '/' + t), themed = theme ? PAGE.replace('<body>', '<link rel="stylesheet" href="/themes/' + theme + '.css"><body>') : PAGE;
  if (file) { res.writeHead(200, { 'content-type': path.endsWith('.css') ? 'text/css' : 'text/javascript' }); res.end(file); } else { res.writeHead(200, { 'content-type': 'text/html' }); res.end(path === '/bare' ? '<!doctype html><title>bare</title><body></body>' : path === '/two' ? PAGE.replace('<body>', '<body><wc44-connect></wc44-connect>') : themed); }
});
await new Promise<void>(r => host.listen(WEB, '127.0.0.1', r));

const c = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function memory() {
  const m = new Map<string, unknown>();
  return { getKeys: async () => [...m.keys()], getEntries: async <T>() => [...m.entries()].map(([k, v]) => [k, c(v)] as [string, T]), getItem: async (k: string) => c(m.get(k)), setItem: async (k: string, v: unknown) => { m.set(k, c(v)); }, removeItem: async (k: string) => { m.delete(k); } };
}
async function official(metadata: { name: string; description: string; url: string; icons: string[]; redirect: { native: string } }) {
  const w = await SignClient.init({ projectId: 'test', relayUrl: 'ws://127.0.0.1:' + PORT, logger: 'silent', storage: memory(), telemetryEnabled: false, signConfig: { disableRequestQueue: true }, metadata,
    /* A Core of its own: two clients on one both answer every proposal, and whichever is first wins. */
    customStoragePrefix: metadata.name === HOSTILE ? 'hostile' : 'plain' });
  w.on('session_proposal', async ev => { await w.approve({ id: ev.id, namespaces: { eip155: { accounts: ['eip155:11155111:' + ADDR], methods: ['personal_sign'], events: ['chainChanged', 'accountsChanged'] } } }); });
  return w;
}
const plain = await official({ name: 'Test Wallet', description: 'the official client', url: 'https://wallet.example', icons: [ICON], redirect: { native: 'testwallet://' } });
/* A name that is markup, a link that would run script, and icons a page must not load. */
const hostile = await official({ name: HOSTILE, description: 'x', url: 'javascript:alert(1)', icons: ['javascript:alert(2)', 'data:text/html,<script>alert(3)</script>', ICON], redirect: { native: 'testwallet://' } });

const exe = process.env['WC44_CHROMIUM'];
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 800, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
const errors: string[] = [];
/* The icon's host does not exist, and a dialog is the hostile wallet's script having run. */
await ctx.route('https://wallet.example/**', r => r.abort());

type Host = HTMLElement & { wallet: { session(): { wallet: { url?: string; icons?: string[] } } | null; wake(): string | null; request(q: { method: string; params: unknown[] }): Promise<unknown> } };
const text = (page: Page, sel: string) => page.textContent(sel);
const shown = (page: Page, tag: string) => page.evaluate(t => document.querySelector(t)!.shadowRoot!.querySelectorAll('*').length, tag);
/* Criterion 9: everything a keyboard or a pointer can use is a button or a link, and has a name. */
const controls = (page: Page) => page.evaluate(() => [...document.querySelectorAll('wc44-connect,wc44-account,wc44-log')].flatMap(h => [...h.shadowRoot!.querySelectorAll<HTMLElement>('*')])
  .filter(e => e.tabIndex >= 0 || e.onclick || e.matches('button,a,input,select,textarea,[role]'))
  .map(e => ({ tag: e.tagName, name: (e.getAttribute('aria-label') || e.textContent || '').trim() })));
async function usable(page: Page, least: number): Promise<void> {
  const found = await controls(page);
  assert.ok(found.length >= least, 'controls: ' + found.length);
  for (const f of found) { assert.match(f.tag, /^(BUTTON|A)$/); assert.ok(f.name, 'a control with no name'); }
  /* Criterion 5: a theme reaches every piece, so every piece has a part. The code's own SVG is one piece. */
  const bare = await page.evaluate(() => [...document.querySelectorAll('wc44-connect,wc44-account,wc44-log')].flatMap(h => [...h.shadowRoot!.querySelectorAll('*')]).filter(e => !e.getAttribute('part') && !e.closest('[part=code],[part=copy-account]')).map(e => e.tagName));
  assert.deepEqual(bare, []);
}

const url = 'http://127.0.0.1:' + WEB + '/?relay=' + encodeURIComponent('ws://127.0.0.1:' + PORT);
const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { errors.push('dialog: ' + d.message()); void d.dismiss(); });
await page.addInitScript(addr => {
  const provider = { on() {}, request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0xaa36a7' : [addr]) };
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Fake Extension', icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', rdns: 'example.fake' }, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce);
}, ADDR);

{ /* The module split: the library alone defines no element. */
  const bare = await ctx.newPage(); bare.on('pageerror', e => errors.push(e.message));
  await bare.goto('http://127.0.0.1:' + WEB + '/bare');
  const defined = await bare.evaluate(async () => { await import('/wc44.js' as string); const before = !!customElements.get('wc44-connect'); await import('/widgets.js' as string); return [before, ...['wc44-connect', 'wc44-account', 'wc44-log'].map(n => !!customElements.get(n))]; });
  assert.deepEqual(defined, [false, true, true, true]);
  console.log('ok  wc44.js alone defines no element, and widgets.js defines the three');
  /* A line break in a wallet's text cannot make the log draw an entry of its own. */
  const lines = await bare.evaluate(async () => { const { createWallet } = await import('/wc44.js' as string); const l = document.createElement('wc44-log') as HTMLElement & { wallet: unknown; write(...p: unknown[]): void }; document.body.append(l); l.wallet = createWallet({ projectId: 't', chains: [1], metadata: { name: 'x' } }); l.write('error', 'no\n00:00:00.000  late answer'); return l.shadowRoot!.querySelector('[part=log]')!.textContent!.split('\n').filter(x => x.includes('late answer')).length + ':' + l.shadowRoot!.querySelector('[part=log]')!.textContent!.split('\n').filter(x => x.startsWith('00:00:00.000')).length; });
  assert.equal(lines, '1:0');
  console.log('ok  one log entry is one line, whatever its text holds');
  await bare.close();
}

{ /* Criterion 5: the same page under each theme, and the connect button takes the theme's accent. */
  const seen: string[] = [], markup: string[] = [];
  for (const theme of ['', ...THEMES]) {
    const themed = await ctx.newPage(); themed.on('pageerror', e => errors.push(e.message));
    await themed.goto('http://127.0.0.1:' + WEB + '/' + theme + '?relay=' + encodeURIComponent('ws://127.0.0.1:' + PORT));
    await themed.waitForSelector('wc44-connect [part=pair]');
    const got = await themed.evaluate(() => {
      const host = document.querySelector('wc44-connect')!, set = getComputedStyle(host).getPropertyValue('--wc44-accent').trim();
      /* The variable's own text, resolved by the browser to the form a computed colour takes. */
      const probe = document.body.appendChild(document.createElement('i')); probe.style.color = set; const accent = getComputedStyle(probe).color; probe.remove();
      return { set, accent, button: getComputedStyle(host.shadowRoot!.querySelector('[part=pair]')!).backgroundColor, markup: document.body.innerHTML };
    });
    if (theme) {
      const source = /--wc44-accent:\s*([^;]+);/.exec(await readFile(new URL('../../src/widgets/themes/' + theme + '.css', import.meta.url), 'utf8'))![1]!;
      assert.equal(got.set, source, theme); assert.equal(got.button, got.accent, theme);
    } else assert.equal(got.set, '');
    seen.push(got.button); markup.push(got.markup);
    await themed.close();
  }
  assert.equal(new Set(seen).size, 3); assert.equal(new Set(markup).size, 1);
  console.log('ok  under no theme, dev and light the same page gives the connect button three accents:', seen.join(' | '));
}

await page.goto(url);
await page.waitForSelector('wc44-connect [part=wallet]'); await page.waitForSelector('wc44-connect [part=pair]');
assert.equal(await shown(page, 'wc44-account'), 0);
await usable(page, 2);
await page.keyboard.press('Tab');
assert.equal(await page.evaluate(() => document.activeElement!.shadowRoot!.activeElement!.getAttribute('part')), 'wallet');
await page.keyboard.press('Enter');
await page.waitForSelector('wc44-account [part=name]');
assert.equal(await text(page, 'wc44-account [part=name]'), 'Fake Extension'); assert.equal(await text(page, 'wc44-account [part=via]'), 'in this browser');
assert.equal(await text(page, 'wc44-account [part=account]'), SHORT); assert.equal(await text(page, 'wc44-account [part=chain]'), '11155111');
await page.click('wc44-account [part=copy-account]'); await page.waitForSelector('wc44-account [part=copy-account][data-ok]');
assert.equal(await page.evaluate(() => navigator.clipboard.readText()), ADDR);
assert.equal(await shown(page, 'wc44-connect'), 0);
await usable(page, 2);
console.log('ok  a wallet in the browser is connected through <wc44-connect> with Tab and Enter alone');
{ /* Outside a secure context there is no clipboard: the copy button reports that instead of throwing. */
  const bare = await ctx.newPage(); bare.on('pageerror', e => errors.push(e.message));
  await bare.addInitScript(addr => {
    Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => undefined });
    const provider = { on() {}, request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0xaa36a7' : [addr]) };
    window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Fake Extension', icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', rdns: 'example.fake' }, provider }) })));
    document.addEventListener('wc44-error', () => { document.body.dataset['failed'] = ''; });
  }, ADDR);
  /* The session the page above connected is resumed here, from the same storage. */
  await bare.goto(url);
  await bare.click('wc44-account [part=copy-account]');
  await bare.waitForSelector('body[data-failed]');
  console.log('ok  with no clipboard the copy button sends wc44-error');
  await bare.close();
}
/* The same wallet set again, as a framework does on each render, adds no second listener. */
await page.evaluate(() => { for (const e of document.querySelectorAll<Host>('wc44-connect,wc44-account,wc44-log')) { const w = e.wallet; e.wallet = w; e.wallet = w; } });
await page.click('wc44-account [part=disconnect]');
await page.waitForSelector('wc44-connect [part=wallet]');
assert.equal(await shown(page, 'wc44-account'), 0);
await page.waitForFunction(() => document.querySelector('wc44-log')!.shadowRoot!.textContent!.includes('disconnected'));
assert.equal(await page.evaluate(() => document.querySelector('wc44-log')!.shadowRoot!.textContent!.split('disconnected').length - 1), 1);
console.log('ok  Disconnect on the page ends it, and all three elements notice');

async function pair(): Promise<string> {
  await page.click('wc44-connect [part=pair]');
  await page.waitForSelector('wc44-connect [part=copy]');
  assert.equal(await page.evaluate(() => document.activeElement!.shadowRoot!.activeElement!.getAttribute('part')), 'copy');
  await page.click('wc44-connect [part=copy]');
  return page.evaluate(() => navigator.clipboard.readText());
}
/* What <wc44-account> puts where a browser would follow or load it, against what the library kept. */
const linked = () => page.evaluate(() => {
  const h = document.querySelector<Host>('wc44-account')!, s = h.wallet.session()!.wallet;
  return { href: [...h.shadowRoot!.querySelectorAll('[href]')].map(e => e.getAttribute('href')), src: [...h.shadowRoot!.querySelectorAll('[src]')].map(e => e.getAttribute('src')), kept: { url: s.url ?? null, icon: (s.icons || [])[0] ?? null, wake: h.wallet.wake() } };
});

const uri = await pair();
assert.match(uri, /^wc:/);
/* This page is not on a phone: no wallet app is here for a link to open. */
assert.equal(await page.$$eval('wc44-connect [part=link]', a => a.length), 0);
{ const png = PNG.sync.read(await (await page.$('wc44-connect [part=code]'))!.screenshot());
  const got = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(got && got.data, uri); }
await usable(page, 2);
console.log('ok  <wc44-connect> offers the code, which reads back as the pairing, and a copy button, and no links off a phone');
await plain.pair({ uri });
await page.waitForSelector('wc44-account [part=name]');
assert.equal(await text(page, 'wc44-account [part=name]'), 'Test Wallet'); assert.equal(await text(page, 'wc44-account [part=via]'), 'by relay');
assert.equal(await text(page, 'wc44-account [part=account]'), SHORT); assert.equal(await text(page, 'wc44-account [part=status]'), 'online');
assert.deepEqual(await linked(), { href: ['https://wallet.example'], src: [ICON], kept: { url: 'https://wallet.example', icon: ICON, wake: 'testwallet://' } });
const plainCount = await shown(page, 'wc44-account');
await usable(page, 3);
console.log('ok  the official wallet pairs over the relay through the elements alone');
/* This wallet answers no request, so one asked of it stays waiting, and the way back to it appears. */
await page.evaluate(() => { document.querySelector<Host>('wc44-account')!.wallet.request({ method: 'personal_sign', params: [] }).catch(() => {}); });
await page.waitForSelector('wc44-account [part=wake]');
assert.equal(await page.getAttribute('wc44-account [part=wake]', 'href'), 'testwallet://');
console.log('ok  the link back to the wallet is shown once a request is waiting on it');
await page.reload();
await page.waitForSelector('wc44-account [part=name]');
assert.equal(await text(page, 'wc44-account [part=name]'), 'Test Wallet'); assert.equal(await shown(page, 'wc44-connect'), 0);
console.log('ok  after a reload the elements resume the session with no script of the page\'s');
await plain.disconnect({ topic: plain.session.getAll()[0]!.topic, reason: { code: 6000, message: 'bye' } });
await page.waitForSelector('wc44-connect [part=pair]');
assert.equal(await shown(page, 'wc44-account'), 0);
console.log('ok  a disconnect from the wallet\'s side returns the page to the picker');

await hostile.pair({ uri: await pair() });
await page.waitForSelector('wc44-account [part=name]');
assert.equal(await text(page, 'wc44-account [part=name]'), HOSTILE);
assert.equal(await shown(page, 'wc44-account'), plainCount);
const got = await linked();
assert.deepEqual(got.kept, { url: null, icon: ICON, wake: 'testwallet://' });
assert.deepEqual(got.href, []); assert.deepEqual(got.src, [ICON]);
console.log('ok  a hostile wallet\'s name is text, its link and bad icons are gone, and nothing more is rendered');

{ /* On a phone with no wallet in the browser the picker pairs unasked, and offers the wallet apps as well as the code. */
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const held = await phone.newPage(); held.on('pageerror', e => errors.push(e.message));
  await held.goto(url);
  await held.waitForSelector('wc44-connect [part=link]');
  assert.deepEqual(await held.$$eval('wc44-connect [part=link]', a => a.map(x => x.textContent)), ['MetaMask', 'Trust', 'Rainbow', 'Any wallet']);
  const last = (await held.$$eval('wc44-connect [part=link]', a => a.map(x => x.getAttribute('href')!))).at(-1)!;
  const png = PNG.sync.read(await (await held.$('wc44-connect [part=code]'))!.screenshot());
  const read = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.match(last, /^wc:/); assert.equal(read && read.data, last); assert.equal(await held.$('wc44-connect [part=pair]'), null);
  console.log('ok  on a phone <wc44-connect> starts the pairing itself, and shows the code and the links to wallet apps');
  /* A phone may reload the page while its user is in the wallet: the pairing offered is the one still offered, and the wallet's answer to it lands. */
  await held.reload();
  await held.waitForSelector('wc44-connect [part=link]');
  assert.equal((await held.$$eval('wc44-connect [part=link]', a => a.map(x => x.getAttribute('href')!))).at(-1), last);
  await plain.pair({ uri: last });
  await held.waitForSelector('wc44-account [part=name]');
  assert.equal(await held.textContent('wc44-account [part=name]'), 'Test Wallet');
  console.log('ok  after a reload the same pairing is offered, and a wallet that approves it is connected');
  /* Once a session has been here, a disconnect leaves the picker waiting to be asked. */
  await held.click('wc44-account [part=disconnect]');
  await held.waitForSelector('wc44-connect [part=pair]'); await held.waitForTimeout(500);
  assert.equal(await held.$('wc44-connect [part=link]'), null);
  console.log('ok  after a disconnect on a phone the picker does not pair again unasked');
  /* With `manual` the picker waits to be asked, on a phone as anywhere. */
  await held.evaluate(() => { localStorage.clear(); });
  await held.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => document.querySelector('wc44-connect')!.setAttribute('manual', '')); });
  await held.reload();
  await held.waitForSelector('wc44-connect [part=pair]'); await held.waitForTimeout(500);
  assert.equal(await held.$('wc44-connect [part=link]'), null);
  console.log('ok  with the attribute manual the picker on a phone starts nothing unasked');
  /* Two pickers for one wallet start one pairing between them, and neither reports a failure. */
  const two = await phone.newPage(); two.on('pageerror', e => errors.push(e.message));
  await two.addInitScript(() => { localStorage.clear(); document.addEventListener('wc44-error', () => { document.body.dataset['failed'] = ''; }); });
  await two.goto(url.replace('/?', '/two?'));
  await two.waitForFunction(() => document.querySelectorAll('wc44-connect').length === 2 && [...document.querySelectorAll('wc44-connect')].every(e => e.shadowRoot!.querySelector('[part=link]')));
  await two.waitForTimeout(500);
  assert.equal(new Set(await two.$$eval('wc44-connect', es => es.map(e => [...e.shadowRoot!.querySelectorAll('[part=link]')].at(-1)!.getAttribute('href')))).size, 1);
  assert.equal(await two.$('body[data-failed]'), null);
  console.log('ok  two pickers on a phone start one pairing, and report no failure');
  await phone.close();
}
{ /* A wallet that rejects with a value that has no text still gets its wc44-error out past the log. */
  const odd = await ctx.newPage(); odd.on('pageerror', e => errors.push(e.message));
  await odd.addInitScript(() => {
    localStorage.clear();
    const provider = { on() {}, request: async () => { throw Object.create(null); } };
    window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Odd Extension', icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', rdns: 'example.odd' }, provider }) })));
    document.addEventListener('wc44-error', () => { document.body.dataset['failed'] = ''; });
  });
  await odd.goto(url);
  await odd.click('wc44-connect [part=wallet]');
  await odd.waitForSelector('body[data-failed]');
  assert.match((await text(odd, 'wc44-log [part=log]')) || '', /failed a value with no text/);
  console.log('ok  a rejection with no text still sends wc44-error, and the log says so');
  await odd.close();
}
assert.deepEqual(errors, []);
await browser.close(); await relay.close(); host.close(); process.exit(0);
