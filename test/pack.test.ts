// The package as npm would pack it: what it lists, what it exports, and that it depends on nothing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(root + 'npm/package.json', 'utf8'));

test('the tarball lists each module with a declaration beside it', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', './npm', '--dry-run', '--json'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as [{ name: string; files: { path: string }[] }];

  const files = pack.files.map(f => f.path);

  assert.equal(pack.name, '@dnzn/wc44');
  for (const f of ['lib/wc44.js', 'lib/wc44.d.ts', 'lib/qr.js', 'lib/qr.d.ts', 'lib/widgets.js', 'lib/widgets.d.ts', 'lib/themes/dev.css', 'lib/themes/light.css', 'lib/types/index.d.ts', 'lib/types/core/qr.d.ts', 'lib/types/widgets/index.d.ts', 'LICENSE', 'README.md', 'package.json']) assert.ok(files.includes(f), f);
  assert.deepEqual(files.filter(f => !/^(lib\/|LICENSE$|README\.md$|package\.json$)/.test(f)), []);
});

test('exports names each entry point with its types and each theme, and only the widgets and themes have a side effect', () => {
  assert.deepEqual(manifest.exports, { '.': { types: './lib/wc44.d.ts', default: './lib/wc44.js' }, './qr': { types: './lib/qr.d.ts', default: './lib/qr.js' }, './widgets': { types: './lib/widgets.d.ts', default: './lib/widgets.js' }, './themes/dev.css': './lib/themes/dev.css', './themes/light.css': './lib/themes/light.css' });
  assert.deepEqual(manifest.sideEffects, ['./lib/widgets.js', './lib/themes/*.css']);
});

test('the widgets load the code beside them, and carry no second copy of it', () => {
  const widgets = readFileSync(root + 'npm/lib/widgets.js', 'utf8');

  assert.match(widgets, /from"\.\/qr\.js"/);
  assert.ok(!widgets.includes('crispEdges'));
});

/* The package is published from a tag (.github/workflows/publish.yml); the repository root never is. */
test('the package can be published, and the repository root cannot', () => {
  assert.equal(manifest.private, undefined);
  assert.equal(JSON.parse(readFileSync(root + 'package.json', 'utf8')).private, true);
});

test('the package depends on nothing at run time', () => {
  for (const k of ['dependencies', 'peerDependencies', 'optionalDependencies', 'bundleDependencies']) assert.equal(manifest[k], undefined, k);
});

test('the installed copy is the build, byte for byte', () => {
  for (const f of ['wc44.js', 'qr.js', 'widgets.js', 'wc44.d.ts', 'qr.d.ts', 'widgets.d.ts', 'themes/dev.css', 'themes/light.css']) assert.deepEqual(readFileSync(root + 'node_modules/@dnzn/wc44/lib/' + f), readFileSync(root + 'npm/lib/' + f), f);
});

test('the build refuses to run with anything in npm/ but the package\'s own four, before it writes', () => {
  const before = readFileSync(root + 'npm/lib/wc44.js');
  writeFileSync(root + 'npm/.npmrc', 'ignore-scripts=false\n');
  let out = '';
  try { execFileSync(process.execPath, ['tools/build.ts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { out = String((e as { stderr: string }).stderr); }
  finally { rmSync(root + 'npm/.npmrc'); }

  assert.match(out, /npm\/ holds what the package must not: \.npmrc/);
  assert.deepEqual(readFileSync(root + 'npm/lib/wc44.js'), before);
});

test('the build reaches no compiler or package through npx', () => {
  assert.doesNotMatch(readFileSync(root + 'tools/build.ts', 'utf8'), /['"]npx['"]/);
});

test('the build refuses to pack anything the compiler writes but a declaration', () => {
  const config = readFileSync(root + 'tsconfig.lib.json', 'utf8');
  writeFileSync(root + 'tsconfig.lib.json', config.replace('"declaration": true', '"declaration": true, "declarationMap": true'));
  let out = '';
  try { execFileSync(process.execPath, ['tools/build.ts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { out = String((e as { stderr: string }).stderr); }
  finally { writeFileSync(root + 'tsconfig.lib.json', config); execFileSync(process.execPath, ['tools/build.ts'], { cwd: root, stdio: 'ignore' }); }

  assert.match(out, /the compiler wrote what the package must not: .*\.d\.ts\.map/);
});

test('the build refuses a file the compiler writes beside the bundles, outside the declarations', () => {
  const config = readFileSync(root + 'tsconfig.lib.json', 'utf8');
  writeFileSync(root + 'tsconfig.lib.json', config.replace('"declaration": true', '"declaration": true, "incremental": true, "tsBuildInfoFile": "npm/lib/lib.tsbuildinfo"'));
  let out = '';
  try { execFileSync(process.execPath, ['tools/build.ts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { out = String((e as { stderr: string }).stderr); }
  finally { writeFileSync(root + 'tsconfig.lib.json', config); execFileSync(process.execPath, ['tools/build.ts'], { cwd: root, stdio: 'ignore' }); }

  assert.match(out, /the compiler wrote what the package must not: lib\.tsbuildinfo/);
});
