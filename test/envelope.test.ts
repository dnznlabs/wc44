// The cipher and the envelope, against the official client's own library as the other side, and
// the cipher against OpenSSL's through Node as a second.
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv } from 'node:crypto';
import { test } from 'node:test';
import { decrypt, encrypt, generateKeyPair } from '@walletconnect/utils';
import { type Bytes, unb64 } from '../src/core/bytes.ts';
import { open, seal } from '../src/core/cipher.ts';
import { decode, encode } from '../src/core/envelope.ts';

const KEY = '0f'.repeat(32);
const bytes = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

test('what seal writes, open reads back, at lengths around the block size', () => {
  for (const n of [0, 1, 15, 16, 17, 63, 64, 65, 200, 20000]) {
    const key = bytes(32), nonce = bytes(12), plain = bytes(n);

    const back = open(key, nonce, seal(key, nonce, plain));

    assert.deepEqual(back, plain);
  }
});

test('seal writes what OpenSSL writes and open reads what OpenSSL wrote, at lengths around the block size', () => {
  for (const n of [0, 1, 15, 16, 17, 63, 64, 65, 127, 128, 129, 1000, 20000]) {
    const key = bytes(32), nonce = bytes(12), plain = bytes(n);
    const c = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    const theirs = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);

    const ours = seal(key, nonce, plain), back = open(key, nonce, new Uint8Array(theirs));

    assert.deepEqual(Buffer.from(ours), theirs);
    assert.deepEqual(back, plain);
    const d = createDecipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    d.setAuthTag(ours.subarray(n));
    assert.deepEqual(Buffer.concat([d.update(ours.subarray(0, n)), d.final()]), Buffer.from(plain));
  }
});

test('a changed byte anywhere in a sealed message is refused', () => {
  const key = bytes(32), nonce = bytes(12), sealed = seal(key, nonce, bytes(80));

  for (const at of [0, 40, 79, 80, 95]) {
    const changed = sealed.slice(); changed[at]! ^= 1;

    assert.throws(() => open(key, nonce, changed), /bad tag/);
  }
});

test('a message too short to carry a tag is refused', () => {
  assert.throws(() => open(bytes(32), bytes(12), bytes(15)), /short message/);
});

test('the official library reads an envelope this library wrote', () => {
  const message = { id: 1, jsonrpc: '2.0', method: 'wc_sessionPing', params: { text: 'é'.repeat(300) } };

  const envelope = encode(KEY, message, bytes(12));

  assert.equal(unb64(envelope)[0], 0);
  assert.deepEqual(JSON.parse(decrypt({ symKey: KEY, encoded: envelope })), message);
});

test('this library reads a type-0 envelope the official library wrote', () => {
  const message = { id: 2, jsonrpc: '2.0', result: true };
  const envelope = encrypt({ symKey: KEY, message: JSON.stringify(message) });

  const got = decode(KEY, envelope);

  assert.deepEqual(got, message);
});

test('an envelope of any type but 0 is refused, a genuine one relabelled included', () => {
  const message = { id: 3, jsonrpc: '2.0', result: true };
  const one = encrypt({ symKey: KEY, message: JSON.stringify(message), type: 1, senderPublicKey: generateKeyPair().publicKey });
  const b = unb64(encrypt({ symKey: KEY, message: JSON.stringify(message) })); b[0] = 2;
  const relabelled = btoa(String.fromCharCode(...b));

  for (const e of [one, relabelled]) assert.throws(() => decode(KEY, e), /not a type 0 envelope/);
});

test('an envelope under another key is refused', () => {
  const envelope = encrypt({ symKey: KEY, message: '{}' });

  assert.throws(() => decode('f0'.repeat(32), envelope), /bad tag/);
});

test('a key or nonce of the wrong length is refused, even as a view into a longer buffer', () => {
  const big = bytes(64), nonce = bytes(12), sealed = seal(bytes(32), nonce, bytes(10));

  for (const [key, n] of [[big.subarray(0, 16), nonce], [bytes(32), big.subarray(0, 8)]] as const) {
    assert.throws(() => seal(key, n, bytes(10)), /bad key or nonce/);
    assert.throws(() => open(key, n, sealed), /bad key or nonce/);
  }
});
