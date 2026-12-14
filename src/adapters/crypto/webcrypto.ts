import { b64, type Bytes, hex, unb64, unhex } from '../../core/bytes.ts';
import type { Cryptography, Random } from '../../core/ports.ts';

/* Named this way because Node's types and the DOM's do not agree on a global `CryptoKey` type. */
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
type Pair = { publicKey: Key; privateKey: Key };

/** WebCrypto, in a browser or in Node. Ed25519 and X25519 arrived in Safari 17, Chrome 137 and
    Firefox 130, and only in a secure context; `available` is false anywhere else. */
export function createWebCrypto(): Cryptography {
  const s = crypto.subtle;
  const raw = async (k: Key) => new Uint8Array(await s.exportKey('raw', k));
  const pair = async (name: string, use: 'deriveBits' | 'sign', enc: (b: Bytes) => string) => {
    const k = await s.generateKey({ name }, true, [use]) as unknown as Pair;
    return { pub: enc(await raw(k.publicKey)), priv: b64(new Uint8Array(await s.exportKey('pkcs8', k.privateKey))) };
  };
  let can: Promise<boolean> | undefined;
  return {
    /* Asked by making a key of each kind, the only test a browser offers. Without a secure context
       there is no `subtle` at all, which fails the same way. */
    available: () => can ||= Promise.all([pair('X25519', 'deriveBits', hex), pair('Ed25519', 'sign', b64)]).then(() => true, () => false),
    sha256: async data => new Uint8Array(await s.digest('SHA-256', data)),
    agreementKey: () => pair('X25519', 'deriveBits', hex),
    async sessionKey(priv, peerPub) {
      const mine = await s.importKey('pkcs8', unb64(priv), { name: 'X25519' }, false, ['deriveBits']);
      const theirs = await s.importKey('raw', unhex(peerPub), { name: 'X25519' }, false, []);
      const ikm = await s.importKey('raw', await s.deriveBits({ name: 'X25519', public: theirs }, mine, 256), 'HKDF', false, ['deriveBits']);
      return hex(new Uint8Array(await s.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new Uint8Array(0) }, ikm, 256)));
    },
    signingKey: () => pair('Ed25519', 'sign', b64),
    async sign(priv, data) {
      return new Uint8Array(await s.sign({ name: 'Ed25519' }, await s.importKey('pkcs8', unb64(priv), { name: 'Ed25519' }, false, ['sign']), data));
    },
  };
}

export function createWebRandom(): Random {
  return n => crypto.getRandomValues(new Uint8Array(n));
}
