import { b64url, base58, cat, hex, te, unb64 } from './bytes.ts';
import type { Clock, Cryptography, Keypair, Random } from './ports.ts';

/** The relay's sign-in: a one-day JWT signed by the client's relay key, which it names as a
    did:key. The relay knows a client by that key and never hands a client its own messages back,
    so the key is kept across loads; a new one on every load would get them. */
export async function relayJwt(rk: Keypair, aud: string, clock: Clock, crypto: Cryptography, random: Random): Promise<string> {
  const iat = Math.floor(clock.now() / 1000), part = (o: unknown) => b64url(te.encode(JSON.stringify(o)));
  const body = part({ alg: 'EdDSA', typ: 'JWT' }) + '.' + part({ iss: 'did:key:z' + base58(cat(new Uint8Array([0xed, 0x01]), unb64(rk.pub))), sub: hex(random(32)), aud, iat, exp: iat + 86400 });
  return body + '.' + b64url(await crypto.sign(rk.priv, te.encode(body)));
}
