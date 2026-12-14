// Builds the two modules a page loads: dist/wc44.js, the library, and dist/qr.js, the QR code,
// which is separate so a page that draws none does not pay for it.   WC44_OUT (dist)
import { build } from 'esbuild';

await build({
  entryPoints: { wc44: 'src/index.ts', qr: 'src/core/qr.ts' },
  outdir: process.env['WC44_OUT'] ?? 'dist',
  bundle: true, minify: true, format: 'esm', target: 'es2022', logLevel: 'warning',
});
