// The protocol's type-0 envelope: one zero byte, the nonce, the sealed JSON, as base64. Nothing this
// client reads comes in another type, and the type byte is not sealed, so any other is refused
// rather than read past: a relabelled copy would otherwise open as a new message.
import { b64, type Bytes, cat, td, te, unb64, unhex } from './bytes.ts';
import { open, seal } from './cipher.ts';

/** `iv` is twelve fresh random bytes; one is never used twice under a key. */
export function encode(symKey: string, obj: unknown, iv: Bytes): string {
  return b64(cat(new Uint8Array([0]), iv, seal(unhex(symKey), iv, te.encode(JSON.stringify(obj)))));
}

export function decode(symKey: string, text: string): unknown {
  const b = unb64(text);
  if (b[0] !== 0) throw new Error('not a type 0 envelope');
  return JSON.parse(td.decode(open(unhex(symKey), b.subarray(1, 13), b.subarray(13))));
}
