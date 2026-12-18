// Builds the npm package and installs it where the repository's own programs import it from.
//   node tools/build.ts
// npm/lib/ gets the modules a page loads, minified, since they are what a contract stores:
// wc44.js, the library; qr.js, the QR code, separate so a page that draws none does not pay for
// it; widgets.js, the custom elements, separate for the same reason; and their types. The package is then packed as npm would pack it and unpacked into
// node_modules/@dnzn/wc44, so the tests, the dev wallet and `make size` all read the tarball's
// files and not the build's.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

process.chdir(`${import.meta.dirname}/..`);
const out = 'npm/lib', tmp = '.tmp/pack', installed = 'node_modules/@dnzn/wc44';

/* What is packed is whatever `npm/` holds that the manifest lets through, and an `.npmrc` there
   would configure the pack. So it holds these four and nothing else, checked before anything is
   written. */
const stray = (await readdir('npm')).filter(f => !['lib', 'LICENSE', 'package.json', 'README.md'].includes(f));
if (stray.length) { console.error(`npm/ holds what the package must not: ${stray.join(', ')}`); process.exit(1); }

await rm(out, { recursive: true, force: true });
await build({
  absWorkingDir: process.cwd(),
  entryPoints: { wc44: 'src/index.ts', qr: 'src/core/qr.ts' },
  outdir: out,
  bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none', logLevel: 'warning',
});
/* The widgets are a module of their own, and draw the code with the page's copy of qr.js beside
   them rather than a second one bundled in. */
await build({
  absWorkingDir: process.cwd(),
  entryPoints: { widgets: 'src/widgets/index.ts' },
  outdir: out,
  bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none', logLevel: 'warning',
  plugins: [{ name: 'qr-beside', setup(b) { b.onResolve({ filter: /core\/qr\.ts$/ }, () => ({ path: './qr.js', external: true })); } }],
});
// The themes, each a stylesheet a page links beside the widgets.
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['src/widgets/themes/dev.css', 'src/widgets/themes/light.css'],
  outdir: `${out}/themes`,
  minify: true, legalComments: 'none', logLevel: 'warning',
});
// npm packs a licence only from the package's own directory.
await copyFile('LICENSE', 'npm/LICENSE');

/* The sources import with `.ts`, which Node runs directly, and the compiler copies that specifier
   into a declaration file unchanged, where a consumer's compiler finds no such file. */
/* The installed compiler by its path: `npx tsc` with none installed fetches a registry package named `tsc`, which is not TypeScript. */
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.lib.json'], { stdio: 'inherit' });
const types = `${out}/types`;
/* The compiler's options live in another file, so what it wrote is checked here, wherever it wrote
   it: declarations only, beside the bundles and the themes, or nothing is packed. */
const extra = (await readdir(out, { recursive: true, withFileTypes: true })).filter(f => f.isFile() && !/\.d\.ts$/.test(f.name) && !(f.parentPath === out && f.name.endsWith('.js')) && !(f.parentPath === `${out}/themes` && f.name.endsWith('.css'))).map(f => f.name);
if (extra.length) { console.error(`the compiler wrote what the package must not: ${extra.join(', ')}`); process.exit(1); }
for (const name of await readdir(types, { recursive: true })) {
  if (!name.endsWith('.d.ts')) continue;
  const text = await readFile(`${types}/${name}`, 'utf8');
  await writeFile(`${types}/${name}`, text.replace(/(from ["']\.{1,2}\/[^"']+)\.ts(["'])/g, '$1.js$2'));
}
// A declaration beside each module, under the module's own name.
await writeFile(`${out}/wc44.d.ts`, "export * from './types/index.js';\n");
await writeFile(`${out}/qr.d.ts`, "export * from './types/core/qr.js';\n");
await writeFile(`${out}/widgets.d.ts`, "export * from './types/widgets/index.js';\n");

await rm(tmp, { recursive: true, force: true }); await mkdir(tmp, { recursive: true });
const [packed] = JSON.parse(execFileSync('npm', ['pack', './npm', '--json', '--ignore-scripts', '--pack-destination', tmp], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })) as [{ filename: string }];
await rm(installed, { recursive: true, force: true }); await mkdir(installed, { recursive: true });
execFileSync('tar', ['-xzf', `${tmp}/${packed.filename}`, '-C', installed, '--strip-components=1']);
console.log(`built ${out}/, packed ${tmp}/${packed.filename}, installed ${installed}/`);
