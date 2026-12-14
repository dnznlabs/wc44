// Key agreement and the relay sign-in, against the official client's own libraries.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyJWT } from '@walletconnect/relay-auth';
import { deriveSymKey, generateKeyPair } from '@walletconnect/utils';
import { createMemoryClock } from '../src/adapters/clock/memory.ts';
import { createSystemClock } from '../src/adapters/clock/system.ts';
import { createWebCrypto, createWebRandom } from '../src/adapters/crypto/webcrypto.ts';
import { relayJwt } from '../src/core/jwt.ts';

const crypto_ = createWebCrypto(), random = createWebRandom();

test('both sides of a key agreement arrive at the official library\'s session key', async () => {
  const ours = await crypto_.agreementKey(), theirs = generateKeyPair();

  const key = await crypto_.sessionKey(ours.priv, theirs.publicKey);

  assert.match(ours.pub, /^[0-9a-f]{64}$/);
  assert.equal(key, deriveSymKey(theirs.privateKey, ours.pub));
});

test('the relay sign-in is a one-day EdDSA token the official verifier accepts', async () => {
  const rk = await crypto_.signingKey(), now = createMemoryClock(1_800_000_000_123);

  const jwt = await relayJwt(rk, 'wss://relay.example', now, crypto_, random);

  const [header, payload] = jwt.split('.').slice(0, 2).map(p => JSON.parse(Buffer.from(p!, 'base64url').toString()));
  assert.deepEqual(header, { alg: 'EdDSA', typ: 'JWT' });
  assert.equal(payload.aud, 'wss://relay.example');
  assert.equal(payload.iat, 1_800_000_000);
  assert.equal(payload.exp - payload.iat, 86400);
  assert.match(payload.sub, /^[0-9a-f]{64}$/);
  /* Every Ed25519 did:key starts this way: it is the multicodec prefix 0xed01 in base58. */
  assert.match(payload.iss, /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/);
  assert.equal(await verifyJWT(jwt), true);
});

test('a token with one changed character does not verify', async () => {
  const jwt = await relayJwt(await crypto_.signingKey(), 'wss://relay.example', createSystemClock(), crypto_, random);
  const at = jwt.lastIndexOf('.') + 5, changed = jwt.slice(0, at) + (jwt[at] === 'A' ? 'B' : 'A') + jwt.slice(at + 1);

  const ok = await Promise.resolve(verifyJWT(changed)).catch(() => false);

  assert.equal(ok, false);
});

test('the same relay key signs in under the same name each time, with a new subject', async () => {
  const rk = await crypto_.signingKey();
  const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());

  const a = claims(await relayJwt(rk, 'wss://relay.example', createSystemClock(), crypto_, random)), b = claims(await relayJwt(rk, 'wss://relay.example', createSystemClock(), crypto_, random));

  assert.equal(a.iss, b.iss);
  assert.notEqual(a.sub, b.sub);
});
