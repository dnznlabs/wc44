/* The dev wallet in a real browser, against the stand-in relay and the official client as the wallet.
   It starts its own copy of the dev host, on a port of its own. WC44_CHROMIUM names a browser
   binary for a machine where Playwright's own cannot launch. */
import assert from 'node:assert/strict';
import { SignClient } from '@walletconnect/sign-client';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { startRelay } from '../relay.mjs';

const PORT = 18556, WEB = 18557, PAGE = 'http://127.0.0.1:' + WEB + '/', ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const relay = startRelay(PORT);
const host = spawn(process.execPath, [new URL('../../tools/serve.mjs', import.meta.url).pathname], { env: { ...process.env, WC44_PORT: String(WEB) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r, no) => { host.stdout.once('data', r); host.once('exit', () => no(new Error('the dev host did not start'))); });
/* The host outlives a failed assertion otherwise, and the test runner waits on it. */
process.on('exit', () => host.kill());
const m = new Map(), c = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const storage = { getKeys: async () => [...m.keys()], getEntries: async () => [...m.entries()].map(([k, v]) => [k, c(v)]), getItem: async k => c(m.get(k)), setItem: async (k, v) => { m.set(k, c(v)); }, removeItem: async k => { m.delete(k); } };
const wallet = await SignClient.init({ projectId: 'test', relayUrl: 'ws://127.0.0.1:' + PORT, logger: 'silent', storage, telemetryEnabled: false, signConfig: { disableRequestQueue: true },
  metadata: { name: 'Test Wallet', description: 'the official client', url: 'https://wallet.example', icons: [], redirect: { native: 'testwallet://' } } });
wallet.on('session_proposal', async ev => { await wallet.approve({ id: ev.id, namespaces: { eip155: { accounts: ['eip155:11155111:' + ADDR], methods: ['eth_sendTransaction', 'personal_sign'], events: ['chainChanged', 'accountsChanged'] } } }); });
wallet.on('session_request', async ev => { await wallet.respond({ topic: ev.topic, response: { id: ev.id, jsonrpc: '2.0', result: '0x' + 'cd'.repeat(32) } }); });

const browser = await chromium.launch({ executablePath: process.env.WC44_CHROMIUM || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
const url = PAGE + '?relay=' + encodeURIComponent('ws://127.0.0.1:' + PORT);
await page.goto(url);
await page.fill('#pid', 'test'); await page.click('#connect');
await page.waitForSelector('#links a');
const names = await page.$$eval('#links a', a => a.map(x => x.textContent));
const uri = await page.$eval('#links a:last-child', a => a.getAttribute('href'));
assert.match(uri, /^wc:/); console.log('ok  the page offers', names.join(', '));
{ /* The code on the page, read back from a screenshot by an independent decoder. */
  const { default: jsQR } = await import('jsqr'); const { PNG } = await import('pngjs');
  const png = PNG.sync.read(await (await page.$('#code')).screenshot());
  const got = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(got && got.data, uri); console.log('ok  the code on the page reads back as the pairing link'); }
await wallet.pair({ uri });
await page.waitForSelector('#live:not([hidden])');
assert.equal(await page.textContent('#acct'), ADDR); assert.equal(await page.textContent('#chn'), '11155111'); assert.equal(await page.textContent('#wname'), 'Test Wallet · by relay');
assert.equal(await page.getAttribute('#wake', 'href'), 'testwallet://');
console.log('ok  the page shows the wallet, account and chain after approval');
await page.click('#send');
await page.waitForFunction(() => document.getElementById('log').textContent.includes('eth_sendTransaction →'));
assert.ok((await page.textContent('#log')).includes('cdcdcd'));
console.log('ok  a transaction request from the page is answered');
await page.reload();
await page.waitForSelector('#live:not([hidden])');
assert.equal(await page.textContent('#acct'), ADDR);
await page.click('#sign');
await page.waitForFunction(() => document.getElementById('log').textContent.includes('personal_sign →'));
console.log('ok  after a reload the page resumes the session and can ask again');
await page.click('#bye'); await page.waitForSelector('#setup:not([hidden])');
console.log('ok  disconnect returns the page to its start');

/* A wallet in the browser: the page finds it by its announcement and uses it with no relay. */
const page2 = await ctx.newPage(); page2.on('pageerror', e => errors.push(e.message));
await page2.addInitScript(addr => {
  const provider = { calls: [], on() {}, request: async ({ method }) => { provider.calls.push(method); return method === 'eth_chainId' ? '0xaa36a7' : method === 'personal_sign' ? '0xfeed' : [addr]; } };
  window.__p = provider;
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Fake Extension', icon: '', rdns: 'example.fake' }, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce); setTimeout(announce, 30);
}, ADDR);
await page2.goto(url);
await page2.click('#inj button');
await page2.waitForSelector('#live:not([hidden])');
assert.equal(await page2.textContent('#wname'), 'Fake Extension · in this browser'); assert.equal(await page2.textContent('#chn'), '11155111');
await page2.click('#sign'); await page2.waitForFunction(() => document.getElementById('log').textContent.includes('personal_sign → "0xfeed"'));
await page2.reload(); await page2.waitForSelector('#live:not([hidden])');
assert.deepEqual(await page2.evaluate(() => window.__p.calls), ['eth_accounts', 'eth_chainId']);
console.log('ok  a wallet in the browser connects, signs, and is resumed after a reload without a prompt');
assert.deepEqual(errors, []);
await browser.close(); await relay.close(); host.kill(); process.exit(0);
