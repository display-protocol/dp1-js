import { test } from 'vitest';
import assert from 'node:assert/strict';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { base64Decode, bytesOf, filled } from '../support/bytes.js';
import {
  AlgEIP191,
  EthereumAddressFromDIDPKH,
  NewEd25519Signer,
  NewEthereumSigner,
  NewEthereumWalletSigner,
  SignMulti,
  SignMultiAsync,
  VerifyMultiSignature,
} from '../../src/sign/index.js';
import { SignProfile, SignProfileAsync } from '../../src/profile/index.js';

const key = new Uint8Array(32).fill(7);
const ts = '2026-12-23T00:00:00Z';
const raw = '{"dpVersion":"1.1.0","title":"Wallet","items":[{"source":"https://example.com/a"}]}';
const [kid] = NewEthereumSigner(key, 1).sign(new Uint8Array(32));
const [address] = EthereumAddressFromDIDPKH(kid);

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

/** What a wallet's `personal_sign` does with the bytes it is given. */
function personalSign(message: Uint8Array, secretKey: Uint8Array = key) {
  const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${message.length}`);
  const hash = keccak_256(Uint8Array.from([...prefix, ...message]));
  const recovered = secp256k1.sign(hash, secretKey, { format: 'recovered', prehash: false });
  return Uint8Array.from([...recovered.subarray(1), recovered[0] + 27]);
}

const wallet = (signMessage: (message: Uint8Array) => Promise<Uint8Array | string>) =>
  NewEthereumWalletSigner(address, 1, signMessage);

test('a wallet signature equals the one the private-key signer makes, and verifies', async () => {
  const expected = SignMulti(raw, NewEthereumSigner(key, 1), 'curator', ts);
  for (const signMessage of [
    async (m: Uint8Array) => personalSign(m),
    async (m: Uint8Array) => `0x${hex(personalSign(m))}`,
    // Some wallets report `v` as 0/1.
    async (m: Uint8Array) => {
      const sig = personalSign(m);
      sig[64] -= 27;
      return sig;
    },
  ]) {
    const sig = await SignMultiAsync(raw, wallet(signMessage), 'curator', ts);
    assert.deepEqual(sig, expected);
    assert.equal(sig.alg, AlgEIP191);
    assert.doesNotThrow(() => VerifyMultiSignature(bytesOf(raw), sig));
  }
});

test('SignMultiAsync accepts a synchronous signer and matches SignMulti', async () => {
  const signer = NewEd25519Signer(`302e020100300506032b657004220420${'01'.repeat(32)}`);
  assert.deepEqual(
    await SignMultiAsync(raw, signer, 'curator', ts),
    SignMulti(raw, signer, 'curator', ts)
  );
});

test('the payload is hashed before the wallet answers', async () => {
  const bytes = bytesOf(raw);
  const pending = SignMultiAsync(
    bytes,
    wallet(async m => personalSign(m)),
    'curator',
    ts
  );
  bytes.set(bytesOf('X'), bytes.indexOf(87));
  assert.deepEqual(await pending, SignMulti(raw, NewEthereumSigner(key, 1), 'curator', ts));
});

test('a signature the address did not make is refused', async () => {
  for (const bad of [
    async (m: Uint8Array) => personalSign(m, new Uint8Array(32).fill(8)),
    // Signing the hex text instead of the bytes.
    async (m: Uint8Array) => personalSign(new TextEncoder().encode(hex(m))),
    async () => filled(65, 1),
    async () => filled(64, 1),
    async () => `0x${'11'.repeat(96)}`,
    async () => undefined as unknown as string,
  ]) {
    await assert.rejects(SignMultiAsync(raw, wallet(bad), 'curator', ts), /signature/);
  }
});

test('a rejected prompt and a disallowed role reach the caller as rejections', async () => {
  const rejected = new Error('User rejected the request.');
  await assert.rejects(
    SignMultiAsync(
      raw,
      wallet(async () => Promise.reject(rejected)),
      'curator',
      ts
    ),
    error => error === rejected
  );
  let prompted = false;
  await assert.rejects(
    SignMultiAsync(
      raw,
      wallet(async m => {
        prompted = true;
        return personalSign(m);
      }),
      'publisher',
      ts
    ),
    /not allowed/
  );
  assert.equal(prompted, false);
});

test('SignProfileAsync matches SignProfile and keeps the subject-key rule', async () => {
  const profile = JSON.stringify({ profileVersion: '0.1.0', entity: { name: 'A', key: kid } });
  const signer = wallet(async m => personalSign(m));
  assert.deepEqual(
    await SignProfileAsync(profile, signer, 'subject', ts),
    SignProfile(profile, NewEthereumSigner(key, 1), 'subject', ts)
  );
  const other = JSON.stringify({ profileVersion: '0.1.0', entity: { name: 'A' } });
  await assert.rejects(SignProfileAsync(other, signer, 'subject', ts), /entity\.key/);
  const signature = await SignProfileAsync(other, signer, 'publisher', ts);
  assert.equal(base64Decode(signature.sig).length, 65);
});
