/* The library with no interface of its own: a blank page, the packed module, and nothing but its
   API. It connects a wallet in the browser, pairs over the stand-in relay with the official client
   as the wallet, and leaves the document as it found it. Then the same page in a browser without
   the curves the relay needs. */
import assert from 'node:assert/strict';
import { SignClient } from '@walletconnect/sign-client';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, type Page } from 'playwright-core';
import { startRelay } from '../relay.ts';

const PORT = 18558, WEB = 18559, ADDR = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const relay = startRelay(PORT);
const lib = await readFile(new URL('../../node_modules/@dnzn/wc44/lib/wc44.js', import.meta.url));
const host = createServer((req, res) => {
  if (req.url === '/wc44.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(lib); } else { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>bare</title><body></body>'); }
});
await new Promise<void>(r => host.listen(WEB, '127.0.0.1', r));

const m = new Map<string, unknown>(), c = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const storage = { getKeys: async () => [...m.keys()], getEntries: async <T>() => [...m.entries()].map(([k, v]) => [k, c(v)] as [string, T]), getItem: async (k: string) => c(m.get(k)), setItem: async (k: string, v: unknown) => { m.set(k, c(v)); }, removeItem: async (k: string) => { m.delete(k); } };
const wallet = await SignClient.init({ projectId: 'test', relayUrl: 'ws://127.0.0.1:' + PORT, logger: 'silent', storage, telemetryEnabled: false, signConfig: { disableRequestQueue: true },
  metadata: { name: 'Test Wallet', description: 'the official client', url: 'https://wallet.example', icons: [] } });
wallet.on('session_proposal', async ev => { await wallet.approve({ id: ev.id, namespaces: { eip155: { accounts: ['eip155:11155111:' + ADDR], methods: ['personal_sign'], events: ['chainChanged', 'accountsChanged'] } } }); });

const exe = process.env['WC44_CHROMIUM'];
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const errors: string[] = [];
/* What the page knows of the library: the module's exports, typed by hand because the page loads
   it by URL. */
interface Lib { createWallet(o: unknown): W }
interface W { capabilities(): Promise<{ relay: boolean }>; wallets(): { id: string }[]; connect(id?: string): Promise<{ uri?: string; approval: Promise<{ accounts: string[] }> }>; disconnect(): Promise<void>; via(): string | null }
type Win = Window & { w: W; approval: Promise<{ accounts: string[] }> };

async function open(): Promise<Page> {
  const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(addr => {
    const provider = { on() {}, request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0xaa36a7' : [addr]) };
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'Fake Extension', icon: '', rdns: 'example.fake' }, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce);
  }, ADDR);
  return page;
}
const make = (page: Page) => page.evaluate(async relayUrl => {
  const lib = await import('/wc44.js' as string) as Lib;
  (window as unknown as Win).w = lib.createWallet({ projectId: 'test', relayUrl, chains: [11155111], metadata: { name: 'bare page' } });
}, 'ws://127.0.0.1:' + PORT);
const nodes = (page: Page) => page.evaluate(() => document.querySelectorAll('*').length + document.body.childNodes.length);

{
  const page = await open();
  await page.goto('http://127.0.0.1:' + WEB + '/');
  const before = await nodes(page);
  await make(page);
  assert.deepEqual(await page.evaluate(() => (window as unknown as Win).w.capabilities()), { relay: true });
  const inBrowser = await page.evaluate(async () => { const w = (window as unknown as Win).w; const { approval } = await w.connect(w.wallets()[0]!.id); const s = await approval; const via = w.via(); await w.disconnect(); return { accounts: s.accounts, via }; });
  assert.deepEqual(inBrowser, { accounts: [ADDR], via: 'example.fake' });
  console.log('ok  a bare page connects a wallet in the browser through the API alone');
  const uri = await page.evaluate(async () => { const win = window as unknown as Win; const { uri, approval } = await win.w.connect(); win.approval = approval; return uri!; });
  await wallet.pair({ uri });
  const byRelay = await page.evaluate(async () => { const win = window as unknown as Win; const s = await win.approval; return { accounts: s.accounts, via: win.w.via() }; });
  assert.deepEqual(byRelay, { accounts: [ADDR], via: 'relay' });
  console.log('ok  the same page pairs with the official wallet over the relay');
  assert.equal(await nodes(page), before);
  console.log('ok  the document has as many nodes after connecting as before:', before);
  await page.close();
}

{
  const page = await open();
  /* A browser below the floor: its WebCrypto has neither curve. */
  await page.addInitScript(() => {
    const real = crypto.subtle.generateKey.bind(crypto.subtle) as (...a: unknown[]) => Promise<unknown>;
    crypto.subtle.generateKey = ((a: { name?: string }, ...rest: unknown[]) => (/25519/.test(String(a && a.name)) ? Promise.reject(new DOMException('Unrecognized name.', 'NotSupportedError')) : real(a, ...rest))) as typeof crypto.subtle.generateKey;
  });
  const sockets: string[] = []; page.on('websocket', ws => sockets.push(ws.url()));
  await page.goto('http://127.0.0.1:' + WEB + '/');
  await make(page);
  assert.deepEqual(await page.evaluate(() => (window as unknown as Win).w.capabilities()), { relay: false });
  console.log('ok  without the curves the relay is reported unavailable before any connect');
  const refused = await page.evaluate(() => (window as unknown as Win).w.connect().then(() => 'connected', (e: Error) => e.message));
  assert.match(refused, /cannot reach a wallet by relay/); assert.deepEqual(sockets, []);
  const inBrowser = await page.evaluate(async () => { const w = (window as unknown as Win).w; const { approval } = await w.connect(w.wallets()[0]!.id); return (await approval).accounts; });
  assert.deepEqual(inBrowser, [ADDR]);
  console.log('ok  and the wallet in the browser still connects');
  await page.close();
}

assert.deepEqual(errors, []);
await browser.close(); await relay.close(); host.close(); process.exit(0);
