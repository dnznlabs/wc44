// What a page pays for the library: each module minified, then gzipped, in bytes. The last line is
// the official client bundled the same way, which is the comparison the README makes.
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const sets = { 'wc44.js': ['src/wc44.js'], 'qr.js': ['src/qr.js'] };
let all = '';
for (const [name, entryPoints] of Object.entries(sets)) {
  const out = await build({ entryPoints, bundle: true, minify: true, format: 'esm', write: false });
  const text = out.outputFiles[0].text;
  all += text;
  console.log(name.padEnd(10), String(text.length).padStart(7), 'minified', String(gzipSync(text, { level: 9 }).length).padStart(6), 'gzipped');
}
console.log('together'.padEnd(10), String(all.length).padStart(7), 'minified', String(gzipSync(all, { level: 9 }).length).padStart(6), 'gzipped');

const official = await build({ stdin: { contents: 'export { SignClient } from "@walletconnect/sign-client"', resolveDir: process.cwd() }, bundle: true, minify: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent' });
const theirs = official.outputFiles[0].text;
console.log('official'.padEnd(10), String(theirs.length).padStart(7), 'minified', String(gzipSync(theirs, { level: 9 }).length).padStart(6), 'gzipped', ' (@walletconnect/sign-client)');
