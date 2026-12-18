// The published interface, frozen: the built declarations against the tracked copy in
// test/fixtures/api.txt. `make api` writes the copy again, and the PR that changes it says whether
// the change is a patch, a minor or a major.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const tracked = root + 'test/fixtures/api.txt';

const declarations = (dir: string): string[] => readdirSync(root + 'npm/' + dir, { withFileTypes: true })
  .sort((a, b) => a.name < b.name ? -1 : 1)
  .flatMap(e => e.isDirectory() ? declarations(dir + '/' + e.name) : e.name.endsWith('.d.ts') ? [dir + '/' + e.name] : []);

const built = declarations('lib').map(f => `// ${f}\n${readFileSync(root + 'npm/' + f, 'utf8').trimEnd()}\n`).join('\n');

test('the built declarations are the tracked interface', () => {
  if (process.env['WC44_API_WRITE']) writeFileSync(tracked, built);

  assert.equal(built, readFileSync(tracked, 'utf8'), 'the public interface changed: run `make api`, and say in the PR whether it is a patch, a minor or a major');
});
