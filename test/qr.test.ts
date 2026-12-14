/* The code qr.js draws, read back by an independent decoder at every version it can produce. */
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { qr } from '../src/core/qr.ts';
const seen = new Set<number>();
for (const n of [1, 10, 17, 30, 50, 75, 100, 130, 150, 190, 228, 232, 270, 320, 360, 420]) {
  const text = n === 190 ? 'wc:' + 'a1'.repeat(32) + '@2?expiryTimestamp=1797240000&relay-protocol=irn&symKey=' + 'b2'.repeat(32) : Array.from({ length: n }, (_, i) => 'abcdefghijklmnopqrstuvwxyz0123456789:/?&=%'[(i * 7) % 42]).join('');
  const c = qr(text), k = 4, q = 4, w = (c.size + q * 2) * k, px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < c.size; y++) for (let x = 0; x < c.size; x++) if (c.dark(x, y))
    for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) { const p = (((y + q) * k + dy) * w + (x + q) * k + dx) * 4; px[p] = px[p + 1] = px[p + 2] = 0; }
  const got = jsQR(px, w, w);
  assert.ok(got, 'no code read at ' + n + ' bytes'); assert.equal(got.data, text); seen.add((c.size - 17) / 4);
}
assert.throws(() => qr('x'.repeat(430)), /too long/);
console.log('ok  read back at versions', [...seen].join(' '));
