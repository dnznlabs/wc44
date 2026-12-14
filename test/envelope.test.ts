// The cipher and the envelope, against the official client's own library as the other side.
import assert from 'node:assert/strict';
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

test('this library reads a type-1 envelope, which carries the sender key before the nonce', () => {
  const message = { id: 3, jsonrpc: '2.0', result: { responderPublicKey: 'ab'.repeat(32) } };
  const envelope = encrypt({ symKey: KEY, message: JSON.stringify(message), type: 1, senderPublicKey: generateKeyPair().publicKey });

  const got = decode(KEY, envelope);

  assert.equal(unb64(envelope)[0], 1);
  assert.deepEqual(got, message);
});

test('an envelope under another key is refused', () => {
  const envelope = encrypt({ symKey: KEY, message: '{}' });

  assert.throws(() => decode('f0'.repeat(32), envelope), /bad tag/);
});
