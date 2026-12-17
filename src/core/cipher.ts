// ChaCha20-Poly1305 (RFC 8439) with no associated data. WebCrypto does not have it.
import { type Bytes, cat } from './bytes.ts';

const rotl = (v: number, n: number) => (v << n) | (v >>> (32 - n));
function block(key: Bytes, nonce: Bytes, counter: number): Bytes {
  const kv = new DataView(key.buffer, key.byteOffset, 32), nv = new DataView(nonce.buffer, nonce.byteOffset, 12);
  const s = new Uint32Array(16);
  s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
  for (let i = 0; i < 8; i++) s[4 + i] = kv.getUint32(i * 4, true);
  s[12] = counter; for (let i = 0; i < 3; i++) s[13 + i] = nv.getUint32(i * 4, true);
  const x = s.slice();
  const qr = (a: number, b: number, c: number, d: number) => {
    x[a]! += x[b]!; x[d] = rotl(x[d]! ^ x[a]!, 16); x[c]! += x[d]!; x[b] = rotl(x[b]! ^ x[c]!, 12);
    x[a]! += x[b]!; x[d] = rotl(x[d]! ^ x[a]!, 8); x[c]! += x[d]!; x[b] = rotl(x[b]! ^ x[c]!, 7);
  };
  for (let i = 0; i < 10; i++) { qr(0, 4, 8, 12); qr(1, 5, 9, 13); qr(2, 6, 10, 14); qr(3, 7, 11, 15); qr(0, 5, 10, 15); qr(1, 6, 11, 12); qr(2, 7, 8, 13); qr(3, 4, 9, 14); }
  const out = new Uint8Array(64), ov = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) ov.setUint32(i * 4, (x[i]! + s[i]!) >>> 0, true);
  return out;
}
function xor(key: Bytes, nonce: Bytes, data: Bytes): Bytes {
  const out = new Uint8Array(data.length);
  for (let i = 0, c = 1; i < data.length; i += 64, c++) { const k = block(key, nonce, c); for (let j = 0; j < 64 && i + j < data.length; j++) out[i + j] = data[i + j]! ^ k[j]!; }
  return out;
}
function poly1305(key: Bytes, msg: Bytes): Bytes {
  const le = (b: Bytes) => { let v = 0n; for (let i = b.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]!); return v; };
  const r = le(key.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, s = le(key.subarray(16, 32)), P = (1n << 130n) - 5n;
  let a = 0n;
  for (let i = 0; i < msg.length; i += 16) { const c = msg.subarray(i, i + 16); a = ((a + le(c) + (1n << BigInt(8 * c.length))) * r) % P; }
  a = (a + s) & ((1n << 128n) - 1n);
  const out = new Uint8Array(16); for (let i = 0; i < 16; i++) { out[i] = Number(a & 0xffn); a >>= 8n; }
  return out;
}
function tag(key: Bytes, nonce: Bytes, ct: Bytes): Bytes {
  const lens = new Uint8Array(16); new DataView(lens.buffer).setUint32(8, ct.length, true);
  return poly1305(block(key, nonce, 0).subarray(0, 32), cat(ct, new Uint8Array((16 - ct.length % 16) % 16), lens));
}

/* Past this the length no longer fits the 32 bits the tag is given below, long before the block counter would wrap. */
const MAX = 0xffffffff;

/* A short key or nonce that is a view into a larger buffer would otherwise be read past its end. */
const sized = (key: Bytes, nonce: Bytes) => { if (key.length !== 32 || nonce.length !== 12) throw new Error('bad key or nonce'); };
export function seal(key: Bytes, nonce: Bytes, plain: Bytes): Bytes { sized(key, nonce); if (plain.length > MAX) throw new Error('too long'); const ct = xor(key, nonce, plain); return cat(ct, tag(key, nonce, ct)); }

/** Throws on a message too short to carry a tag, and on a tag that does not match. */
export function open(key: Bytes, nonce: Bytes, sealed: Bytes): Bytes {
  if (sealed.length < 16) throw new Error('short message');
  sized(key, nonce); if (sealed.length > MAX + 16) throw new Error('too long');
  const ct = sealed.subarray(0, sealed.length - 16), want = sealed.subarray(sealed.length - 16), got = tag(key, nonce, ct);
  let d = 0; for (let i = 0; i < 16; i++) d |= want[i]! ^ got[i]!;
  if (d) throw new Error('bad tag');
  return xor(key, nonce, ct);
}
