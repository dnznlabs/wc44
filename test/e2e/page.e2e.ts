/* The dev wallet in a real browser, against the stand-in relay and the official client as the wallet.
   It starts its own copy of the dev host, on a port of its own. WC44_CHROMIUM names a browser
   binary for a machine where Playwright's own cannot launch. */
import assert from 'node:assert/strict';
import { SignClient } from '@walletconnect/sign-client';
import { spawn } from 'node:child_process';
import { chromium, type Page } from 'playwright-core';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { startRelay } from '../relay.ts';

const PORT = 18556, WEB = 18557, PAGE = 'http://127.0.0.1:' + WEB + '/', ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const relay = startRelay(PORT);
const host = spawn(process.execPath, [new URL('../../tools/serve.ts', import.meta.url).pathname], { env: { ...process.env, WC44_PORT: String(WEB) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r, no) => { host.stdout.once('data', r); host.once('exit', () => no(new Error('the dev host did not start'))); });
/* The host outlives a failed assertion otherwise, and the test runner waits on it. */
process.on('exit', () => host.kill());
const m = new Map<string, unknown>(), c = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const storage = { getKeys: async () => [...m.keys()], getEntries: async <T>() => [...m.entries()].map(([k, v]) => [k, c(v)] as [string, T]), getItem: async (k: string) => c(m.get(k)), setItem: async (k: string, v: unknown) => { m.set(k, c(v)); }, removeItem: async (k: string) => { m.delete(k); } };
const wallet = await SignClient.init({ projectId: 'test', relayUrl: 'ws://127.0.0.1:' + PORT, logger: 'silent', storage, telemetryEnabled: false, signConfig: { disableRequestQueue: true },
  metadata: { name: 'Test Wallet', description: 'the official client', url: 'https://wallet.example', icons: [], redirect: { native: 'testwallet://' } } });
wallet.on('session_proposal', async ev => { await wallet.approve({ id: ev.id, namespaces: { eip155: { accounts: ['eip155:11155111:' + ADDR], methods: ['eth_sendTransaction', 'personal_sign'], events: ['chainChanged', 'accountsChanged'] } } }); });
wallet.on('session_request', async ev => { await wallet.respond({ topic: ev.topic, response: { id: ev.id, jsonrpc: '2.0', result: '0x' + 'cd'.repeat(32) } }); });

const exe = process.env['WC44_CHROMIUM'];
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
const url = PAGE + '?relay=' + encodeURIComponent('ws://127.0.0.1:' + PORT);
const logged = (p: Page, what: string) => p.waitForFunction(w => document.querySelector('wc44-log')!.shadowRoot!.textContent!.includes(w), what);
const logText = (p: Page) => p.evaluate(() => document.querySelector('wc44-log')!.shadowRoot!.textContent!);
await page.goto(url);
/* This page is on a phone, so the picker pairs unasked; the wallet made for the new project ID takes that pairing up. */
await page.waitForSelector('wc44-connect [part=link]');
await page.fill('#pid', 'test');
await page.waitForSelector('wc44-connect [part=link]');
const names = await page.$$eval('wc44-connect [part=link]', a => a.map(x => x.textContent));
const uri = (await page.$$eval('wc44-connect [part=link]', a => a.map(x => x.getAttribute('href')!))).at(-1)!;
assert.match(uri, /^wc:/); console.log('ok  the page offers', names.join(', '));
{ /* The code on the page, read back from a screenshot by an independent decoder. */
  const png = PNG.sync.read(await (await page.$('wc44-connect [part=code]'))!.screenshot());
  const got = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(got && got.data, uri); console.log('ok  the code on the page reads back as the pairing link'); }
await wallet.pair({ uri });
await page.waitForSelector('wc44-account [part=name]');
assert.equal(await page.textContent('wc44-account [part=account]'), ADDR.slice(0, 6) + '…' + ADDR.slice(-4)); assert.equal(await page.getAttribute('wc44-account [part=account]', 'title'), ADDR); assert.equal(await page.textContent('wc44-account [part=chain]'), '11155111');
/* Was one string, 'Test Wallet · by relay'; the element shows the name and the way in two pieces. */
assert.equal(await page.textContent('wc44-account [part=name]'), 'Test Wallet'); assert.equal(await page.textContent('wc44-account [part=via]'), 'by relay');
assert.equal(await page.$('wc44-account [part=wake]'), null);
console.log('ok  the page shows the wallet, account and chain after approval');
/* The way back to the wallet is there while the wallet has the request, and at no other time. */
await page.evaluate(() => { const root = document.querySelector('wc44-account')!.shadowRoot!; new MutationObserver(() => { const a = root.querySelector('[part=wake]'); if (a) (window as unknown as { __wake: string | null }).__wake = a.getAttribute('href'); }).observe(root, { childList: true, subtree: true }); });
await page.click('#send');
await logged(page, 'eth_sendTransaction →');
assert.equal(await page.evaluate(() => (window as unknown as { __wake: string | null }).__wake), 'testwallet://'); assert.equal(await page.$('wc44-account [part=wake]'), null);
assert.ok((await logText(page)).includes('cdcdcd'));
console.log('ok  a transaction request from the page is answered');
await page.reload();
await page.waitForSelector('wc44-account [part=name]');
assert.equal(await page.getAttribute('wc44-account [part=account]', 'title'), ADDR);
await page.click('#sign');
await logged(page, 'personal_sign →');
console.log('ok  after a reload the page resumes the session and can ask again');
await page.click('wc44-account [part=disconnect]'); await page.waitForSelector('#setup:not([hidden])');
/* The picker paired by itself once; after a disconnect it waits to be asked (#74 F19). */
await page.waitForSelector('wc44-connect [part=pair]');
assert.equal(await page.$('wc44-connect [part=link]'), null);
console.log('ok  disconnect returns the page to its start, where a phone is offered the pair button');

/* A wallet in the browser: the page finds it by its announcement and uses it with no relay. */
const page2 = await ctx.newPage(); page2.on('pageerror', e => errors.push(e.message));
await page2.addInitScript(addr => {
  const provider = { calls: [] as string[], on() {}, request: async ({ method }: { method: string }) => { provider.calls.push(method); return method === 'eth_chainId' ? '0xaa36a7' : method === 'personal_sign' ? '0xfeed' : [addr]; } };
  (window as unknown as { __p: typeof provider }).__p = provider;
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Fake Extension', icon: '', rdns: 'example.fake' }, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce); setTimeout(announce, 30);
}, ADDR);
await page2.goto(url);
await page2.click('wc44-connect [part=wallet]');
await page2.waitForSelector('wc44-account [part=name]');
assert.equal(await page2.textContent('wc44-account [part=name]'), 'Fake Extension'); assert.equal(await page2.textContent('wc44-account [part=via]'), 'in this browser'); assert.equal(await page2.textContent('wc44-account [part=chain]'), '11155111');
await page2.click('#sign'); await logged(page2, 'personal_sign → "0xfeed"');
await page2.reload(); await page2.waitForSelector('wc44-account [part=name]');
assert.deepEqual(await page2.evaluate(() => (window as unknown as { __p: { calls: string[] } }).__p.calls), ['eth_accounts', 'eth_chainId']);
console.log('ok  a wallet in the browser connects, signs, and is resumed after a reload without a prompt');

{ /* The dev site: every page answers and runs clean, and nothing else is served. */
  const site = await ctx.newPage(); site.on('pageerror', e => errors.push(e.message));
  for (const path of ['', 'widget', 'style', 'docs']) {
    const res = await site.goto(PAGE + path);
    assert.equal(res!.status(), 200, path);
    await site.waitForFunction(() => !!customElements.get('wc44-connect'));
  }
  await site.goto(PAGE + 'widget'); await site.waitForSelector('wc44-connect [part=box]'); await site.waitForSelector('wc44-log [part=log]');
  /* The styled example is a working wallet: the chip opens the panel, and the page prints its own source. */
  await site.goto(PAGE + 'style'); assert.equal(await site.textContent('.wallet summary'), 'connect');
  assert.equal(await site.isVisible('wc44-connect'), false); await site.click('.wallet summary'); await site.waitForSelector('wc44-connect [part=box]', { state: 'visible' });
  for (const [show, text] of [['.corner', '<wc44-account>'], ['#look', '::part(disconnect)'], ['#chip', '.wallet summary'], ['#script', 'wallet.session()'], ['.own', '<dialog>'], ['#own-look', '.own .chip'], ['#own-script', 'qrSvg(uri)']]) assert.ok((await site.textContent(`pre[data-show="${show}"]`))!.includes(text!), show);
  /* The second example has no wc44 element in it: its own chip opens its own dialog. */
  assert.equal(await site.locator('.own').locator('wc44-connect,wc44-account,wc44-log').count(), 0); await site.click('.own .chip'); await site.waitForSelector('.own dialog[open] .phone', { state: 'visible' });
  for (const path of ['widgets', 'widgets/connect', 'widget/', 'docs/', 'demo/index.html', '../package.json']) assert.equal((await site.goto(PAGE + path))!.status(), 404, path);
  console.log('ok  the dev dapp, the widget page, the styled example and the documentation load clean, and any other path is a 404');
  await site.close();
}

{ /* The log is a piece a page may leave out: with it off there is no such element, and the rest works. */
  const page3 = await ctx.newPage(); page3.on('pageerror', e => errors.push(e.message));
  await page3.goto(url + '&log=off');
  await page3.waitForSelector('wc44-connect [part=box]');
  assert.equal(await page3.evaluate(() => document.querySelectorAll('wc44-log').length), 0);
  await page3.fill('#pid', 'test');
  await page3.waitForSelector('wc44-connect [part=link]');
  console.log('ok  with the log off the page has no log element and still starts a pairing');
}
assert.deepEqual(errors, []);
await browser.close(); await relay.close(); host.kill(); process.exit(0);
