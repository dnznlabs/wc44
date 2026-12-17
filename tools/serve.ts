// The dev host: the demo page and the packed library. WC44_PORT (4400), WC44_HOST (127.0.0.1).
// WC44_REOWN_PROJECT_ID, if set, is the dev wallet's default project ID, so it lives in no tracked file.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const port = Number(process.env['WC44_PORT'] ?? 4400);
const host = process.env['WC44_HOST'] ?? '127.0.0.1';

// A lookup, not a path join on the URL: nothing a request says is a path.
// The library is the unpacked tarball `make build` installs, so the page runs what the package ships.
const LIB = 'node_modules/@dnzn/wc44/lib/';
const HTML = 'text/html; charset=utf-8', JS = 'text/javascript; charset=utf-8', CSS = 'text/css; charset=utf-8';
// Served only in the shape of a project ID, so the variable cannot put anything else on the page.
const projectId = /^[0-9a-f]{32}$/.test(process.env['WC44_REOWN_PROJECT_ID'] ?? '') ? process.env['WC44_REOWN_PROJECT_ID']! : '';
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['demo/index.html', HTML],
  '/wc44.js': [LIB + 'wc44.js', JS],
  '/qr.js': [LIB + 'qr.js', JS],
  '/widgets.js': [LIB + 'widgets.js', JS],
  '/themes/dev.css': [LIB + 'themes/dev.css', CSS],
  '/themes/light.css': [LIB + 'themes/light.css', CSS],
};

createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (path === '/project-id') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); res.end(projectId); return; }
  const hit = FILES[path];
  if (!hit) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('wc44: no such page\n'); return; }
  readFile(new URL('../' + hit[0], import.meta.url)).then(
    (body) => { res.writeHead(200, { 'content-type': hit[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); res.end(body); },
    () => { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('wc44: ' + hit[0] + " is missing; run 'make build'\n"); },
  );
}).listen(port, host, () => console.log(`wc44 dev wallet on http://${host}:${port}/`));
