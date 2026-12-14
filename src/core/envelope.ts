// The protocol's type-0 envelope: one zero byte, the nonce, the sealed JSON, as base64. A type-1
// envelope carries the sender's public key after the type byte; a wallet may answer with one.
import { b64, type Bytes, cat, td, te, unb64, unhex } from './bytes.ts';
import { open, seal } from './cipher.ts';

/** `iv` is twelve fresh random bytes; one is never used twice under a key. */
export function encode(symKey: string, obj: unknown, iv: Bytes): string {
  return b64(cat(new Uint8Array([0]), iv, seal(unhex(symKey), iv, te.encode(JSON.stringify(obj)))));
}

export function decode(symKey: string, text: string): unknown {
  const b = unb64(text), at = b[0] === 1 ? 33 : 1;
  return JSON.parse(td.decode(open(unhex(symKey), b.subarray(at, at + 12), b.subarray(at + 12))));
}
