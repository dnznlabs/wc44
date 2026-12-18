// Fails unless every file in audits/SCOPE is, byte for byte, what the newest audit read: the hashes
// under "In the repository" in its BLIND.md (M03 criterion 6). The publish workflow runs it on the
// tag, so the review of record is of the bytes that ship.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
/* Run directories are dates with an optional letter, so their names sort in the order they ran. */
const runs = readdirSync(root + 'audits', { withFileTypes: true }).filter(e => e.isDirectory() && /^\d{4}-\d\d-\d\d[a-z]?$/.test(e.name)).map(e => e.name).sort();
const newest = runs.at(-1);
if (!newest) throw new Error('no audit run under audits/');

const blind = readFileSync(root + 'audits/' + newest + '/BLIND.md', 'utf8');
const section = /## In the repository[^\n]*\n+```\n([\s\S]*?)```/.exec(blind);
if (!section) throw new Error('audits/' + newest + '/BLIND.md has no "In the repository" block');
const read = new Map(section[1]!.trim().split('\n').map(l => { const [hash, path] = l.trim().split(/\s+/); return [path!, hash!]; }));

const scope = readFileSync(root + 'audits/SCOPE', 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
const wrong: string[] = [];
for (const path of scope) {
  const hash = createHash('sha256').update(readFileSync(root + path)).digest('hex');
  if (read.get(path) !== hash) wrong.push(path + (read.has(path) ? ' differs' : ' was not read'));
}
for (const path of read.keys()) if (!scope.includes(path)) wrong.push(path + ' was read but is no longer in scope');

if (wrong.length) {
  console.error('not what audits/' + newest + ' read:\n  ' + wrong.join('\n  ') + '\na change to a scoped file after the newest audit means another `make audit`');
  process.exit(1);
}
console.log('audited: the ' + scope.length + ' scoped files are what audits/' + newest + ' read');
