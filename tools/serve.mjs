// The dev host: the demo pages and the library source, unbuilt. WC44_PORT (4400), WC44_HOST (127.0.0.1).
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const port = Number(process.env.WC44_PORT ?? 4400);
const host = process.env.WC44_HOST ?? '127.0.0.1';

// A lookup, not a path join on the URL: nothing a request says is a path.
const HTML = 'text/html; charset=utf-8', JS = 'text/javascript; charset=utf-8';
const FILES = {
  '/': ['demo/index.html', HTML],
  '/wc44.js': ['src/wc44.js', JS],
  '/qr.js': ['src/qr.js', JS],
};

createServer((req, res) => {
  const hit = FILES[new URL(req.url ?? '/', 'http://localhost').pathname];
  if (!hit) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('wc44: no such page\n'); return; }
  readFile(new URL('../' + hit[0], import.meta.url)).then(
    (body) => { res.writeHead(200, { 'content-type': hit[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); res.end(body); },
    () => { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('wc44: ' + hit[0] + ' is missing\n'); },
  );
}).listen(port, host, () => console.log(`wc44 dev wallet on http://${host}:${port}/`));
