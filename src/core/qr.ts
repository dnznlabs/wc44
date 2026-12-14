/* A QR code for a short text, enough for a pairing link (about 190 bytes): byte mode, error
   correction L, versions 1 to 13, one fixed mask. A fixed mask is valid, since the code says which
   one it used; choosing the best of the eight by the standard's penalty score is left out. */

/* Per version at level L: error-correction codewords per block, then the data codewords of each block. */
const BLOCKS: number[][] = [[], [7, 19], [10, 34], [15, 55], [20, 80], [26, 108], [18, 68, 68], [20, 78, 78], [24, 97, 97], [30, 116, 116],
  [18, 68, 68, 69, 69], [20, 81, 81, 81, 81], [24, 92, 92, 93, 93], [26, 107, 107, 107, 107]];
const ALIGN: number[][] = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62]];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a: number, b: number): number => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);
function remainder(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next: number[] = new Array(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j]! ^= g; next[j + 1]! ^= mul(g, EXP[i]!); }); gen = next; }
  const rem: number[] = new Array(n).fill(0);
  for (const d of data) { const f = d ^ rem.shift()!; rem.push(0); for (let j = 0; j < n; j++) rem[j]! ^= mul(gen[j + 1]!, f); }
  return rem;
}

/** The code for `text` as `{ size, dark(x, y) }`. Throws when the text is too long for version 13. */
export interface Code { size: number; dark(x: number, y: number): boolean }

export function qr(text: string): Code {
  const bytes = new TextEncoder().encode(text);
  let v = 1; const room = (n: number) => { const d = BLOCKS[n]!.slice(1).reduce((a, b) => a + b, 0); return Math.floor((d * 8 - 4 - (n < 10 ? 8 : 16)) / 8); };
  while (v <= 13 && room(v) < bytes.length) v++;
  if (v > 13) throw new Error('too long for a code');
  const [ec, ...sizes] = BLOCKS[v] as [number, ...number[]], total = sizes.reduce((a, b) => a + b, 0);

  const bits: number[] = []; const put = (val: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data: number[] = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad);

  const blocks: number[][] = [], eccs: number[][] = []; let at = 0;
  for (const n of sizes) { const b = data.slice(at, at + n); at += n; blocks.push(b); eccs.push(remainder(b, ec)); }
  const stream: number[] = [];
  for (let i = 0; i < Math.max(...sizes); i++) for (const b of blocks) if (i < b.length) stream.push(b[i]!);
  for (let i = 0; i < ec; i++) for (const e of eccs) stream.push(e[i]!);

  const size = v * 4 + 17, m = new Uint8Array(size * size), fn = new Uint8Array(size * size);
  const set = (x: number, y: number, on: unknown) => { if (x < 0 || y < 0 || x >= size || y >= size) return; m[y * size + x] = on ? 1 : 0; fn[y * size + x] = 1; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as [number, number][])
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const al = ALIGN[v]!;
  for (const cx of al) for (const cy of al) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  /* Format: level L (01) and mask 0, with its BCH code, written twice. */
  { const d = 1 << 3; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const f = ((d << 10) | r) ^ 0x5412, bit = (i: number) => (f >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1); }
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const f = (v << 12) | r;
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), b = Math.floor(i / 3), on = (f >>> i) & 1; set(a, b, on); set(b, a, on); } }

  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (fn[y * size + x]) continue;
      const on = i < stream.length * 8 ? (stream[i >>> 3]! >>> (7 - (i & 7))) & 1 : 0; i++;
      m[y * size + x] = on ^ ((x + y) % 2 === 0 ? 1 : 0);
    }
  }
  return { size, dark: (x, y) => m[y * size + x] === 1 };
}

/** The same code as an SVG document's text, with the quiet margin the standard asks for. */
export function qrSvg(text: string): string {
  const c = qr(text), q = 4; let d = '';
  for (let y = 0; y < c.size; y++) for (let x = 0; x < c.size; x++) if (c.dark(x, y)) d += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z';
  const n = c.size + q * 2;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges"><rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}
