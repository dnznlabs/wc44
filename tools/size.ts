// What a page pays for the library: each module of the packed library, then gzipped, in bytes. The last line is the
// official client bundled the same way, which is the comparison the README makes.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const row = (name: string, text: string, note = '') => console.log(name.padEnd(14), String(text.length).padStart(7), 'minified', String(gzipSync(text, { level: 9 }).length).padStart(6), 'gzipped', note);
const out = 'node_modules/@dnzn/wc44/lib';
let all = '';
for (const name of ['wc44.js', 'qr.js', 'widgets.js', 'themes/dev.css']) { const text = readFileSync(`${out}/${name}`, 'utf8'); all += text; row(name, text); }
row('together', all);

// One SSTORE2 chunk, as the dapp fragment budgets it. Past this the library no longer fits in one contract.
const MAX = 24_000, both = gzipSync(all, { level: 9 }).length;
if (both > MAX) { console.error(`the modules together are ${both} B gzipped, over the ${MAX} B of one chunk`); process.exitCode = 1; }

const official = await build({ stdin: { contents: 'export { SignClient } from "@walletconnect/sign-client"', resolveDir: process.cwd() }, bundle: true, minify: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent' });
row('official', official.outputFiles[0]!.text, ' (@walletconnect/sign-client)');
