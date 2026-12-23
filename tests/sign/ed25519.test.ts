// The runtime-neutral Ed25519 implementation: same signatures and the same verdicts as
// OpenSSL, on every runtime. `parity.node.test.ts` asks `node:crypto` directly; this file runs
// where there is none, against verdicts pinned from it.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  ed25519PublicKeyBytes,
  ed25519PublicKeyFromSeed,
  ed25519Seed,
  ed25519Sign,
  ed25519Verify,
} from '../../src/sign/ed25519.js';
import {
  NewEd25519Signer,
  SignLegacyEd25519,
  VerifyLegacyEd25519,
  VerifyMultiSignature,
  SignMultiEd25519,
} from '../../src/sign/index.js';
import { nodeBuiltin } from '../../src/runtime.js';
import { base64urlEncode, bytesOf, hexDecode, hexEncode } from '../support/bytes.js';
import { ed25519Pkcs8, ed25519Spki, generateEd25519KeyPair } from '../support/keys.js';
import vectors from './ed25519-vectors.json';

// RFC 8032 §7.1, TEST 1.
const rfcSeed = hexDecode('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60');
const rfcPublicKey = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
const rfcSignature =
  'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';

const pem = (label: string, der: Uint8Array) => {
  // Standard base64 with padding, 64 columns: what `openssl` writes.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let body = '';
  for (let i = 0; i < der.length; i += 3) {
    const chunk = der.subarray(i, i + 3);
    const n = (chunk[0] << 16) | ((chunk[1] ?? 0) << 8) | (chunk[2] ?? 0);
    body +=
      alphabet[n >> 18] +
      alphabet[(n >> 12) & 63] +
      (chunk.length > 1 ? alphabet[(n >> 6) & 63] : '=') +
      (chunk.length > 2 ? alphabet[n & 63] : '=');
  }
  const lines = body.match(/.{1,64}/g)!.join('\n');
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
};

test('signs the RFC 8032 test vector byte for byte', () => {
  assert.equal(hexEncode(ed25519PublicKeyFromSeed(rfcSeed)), rfcPublicKey);
  const signature = ed25519Sign(new Uint8Array(0), rfcSeed);
  assert.equal(hexEncode(signature), rfcSignature);
  assert.equal(ed25519Verify(signature, new Uint8Array(0), hexDecode(rfcPublicKey)), true);
});

test('gives every pinned edge case the verdict OpenSSL gives it', () => {
  assert.ok(vectors.length > 100);
  const accepted = vectors.filter(v => v.valid).length;
  assert.ok(accepted > 20 && accepted < vectors.length - 20, 'both verdicts are represented');
  for (const [index, v] of vectors.entries()) {
    assert.equal(
      ed25519Verify(hexDecode(v.signature), hexDecode(v.message), hexDecode(v.publicKey)),
      v.valid,
      `vector ${index} (${v.kind})`
    );
  }
});

test('verify answers false, never throws, for malformed input', () => {
  const publicKey = hexDecode(rfcPublicKey);
  const signature = hexDecode(rfcSignature);
  assert.equal(ed25519Verify(signature.subarray(0, 63), new Uint8Array(0), publicKey), false);
  assert.equal(ed25519Verify(new Uint8Array(0), new Uint8Array(0), publicKey), false);
  assert.equal(ed25519Verify(signature, new Uint8Array(0), publicKey.subarray(1)), false);
  // Not a point on the curve.
  const offCurve = new Uint8Array(32).fill(0xff);
  offCurve[0] = 0x02;
  offCurve[31] = 0x7f;
  assert.equal(ed25519Verify(signature, new Uint8Array(0), offCurve), false);
});

test('reads a private key from every portable container', () => {
  const der = ed25519Pkcs8(rfcSeed);
  const want = hexEncode(rfcSeed);
  assert.equal(hexEncode(ed25519Seed(der)), want);
  assert.equal(hexEncode(ed25519Seed(hexEncode(der))), want);
  assert.equal(hexEncode(ed25519Seed(`0x${hexEncode(der)}`)), want);
  assert.equal(hexEncode(ed25519Seed(base64urlEncode(der))), want);
  assert.equal(hexEncode(ed25519Seed({ key: der, format: 'der', type: 'pkcs8' })), want);
  assert.equal(hexEncode(ed25519Seed({ key: pem('PRIVATE KEY', der), format: 'pem' })), want);
  assert.equal(hexEncode(ed25519Seed({ key: pem('PRIVATE KEY', der) })), want);
  // Bare bytes holding the text of an unencrypted PEM, with no descriptor around them.
  assert.equal(hexEncode(ed25519Seed(bytesOf(pem('PRIVATE KEY', der)))), want);
  const jwk = { kty: 'OKP', crv: 'Ed25519', d: base64urlEncode(rfcSeed) };
  assert.equal(hexEncode(ed25519Seed({ key: jwk, format: 'jwk' })), want);
  // Anything that exports itself as DER, as a Node KeyObject does.
  const keyObject = { type: 'private', asymmetricKeyType: 'ed25519', export: () => der };
  assert.equal(hexEncode(ed25519Seed(keyObject)), want);
});

test('refuses what is not an Ed25519 private key', () => {
  assert.throws(() => ed25519Seed(null), /private key is required/);
  assert.throws(() => ed25519Seed(undefined), /private key is required/);
  assert.throws(() => ed25519Seed('not a key!'), /invalid private key encoding/);
  assert.throws(() => ed25519Seed(new Uint8Array(32)));
  assert.throws(() => ed25519Seed({ type: 'public', export: () => new Uint8Array(0) }), /private/);
  assert.throws(
    () => ed25519Seed({ type: 'private', asymmetricKeyType: 'rsa', export: () => rfcSeed }),
    /expected an ed25519 key/
  );
  assert.throws(() => NewEd25519Signer('zz zz'), /invalid private key encoding/);
});

test('reads a public key from every portable container, and from a private key', () => {
  const publicKey = hexDecode(rfcPublicKey);
  const spki = ed25519Spki(publicKey);
  const pkcs8 = ed25519Pkcs8(rfcSeed);
  const forms = [
    spki,
    pkcs8,
    pem('PUBLIC KEY', spki),
    bytesOf(pem('PUBLIC KEY', spki)),
    pem('PRIVATE KEY', pkcs8),
    { key: spki, format: 'der', type: 'spki' },
    { key: pkcs8, format: 'der', type: 'pkcs8' },
    { key: pem('PUBLIC KEY', spki), format: 'pem' },
    { key: { kty: 'OKP', crv: 'Ed25519', x: base64urlEncode(publicKey) }, format: 'jwk' },
    { key: { kty: 'OKP', crv: 'Ed25519', d: base64urlEncode(rfcSeed) }, format: 'jwk' },
    { type: 'public', asymmetricKeyType: 'ed25519', export: () => spki },
    { type: 'private', asymmetricKeyType: 'ed25519', export: () => pkcs8 },
  ];
  for (const [index, form] of forms.entries())
    assert.equal(hexEncode(ed25519PublicKeyBytes(form)), rfcPublicKey, `form ${index}`);
});

test('a key container no runtime can read is refused, wherever it runs', () => {
  assert.throws(() =>
    ed25519PublicKeyBytes('-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----')
  );
  assert.throws(() => ed25519PublicKeyBytes(new Uint8Array(32)));
  assert.throws(() => ed25519Seed({ key: 'nothing', format: 'pem', passphrase: 'x' }));
  // Off Node there is no node:crypto to fall back on, and the error says what to pass instead.
  if (!nodeBuiltin('node:crypto'))
    assert.throws(
      () => ed25519Seed({ key: 'nothing', format: 'pem', passphrase: 'x' }),
      /unsupported ed25519 private key format/
    );
});

test('signs and verifies end to end with DER keys, legacy and multi-signature', async () => {
  const { privateKey, publicKey } = generateEd25519KeyPair();
  const raw = bytesOf('{"dpVersion":"1.0.0","title":"x","items":[{"source":"https://a"}]}');
  const legacy = SignLegacyEd25519(raw, privateKey);
  assert.match(legacy, /^ed25519:[0-9a-f]{128}$/);
  assert.doesNotThrow(() => VerifyLegacyEd25519(raw, legacy, publicKey));
  assert.throws(() => VerifyLegacyEd25519(bytesOf('{"title":"y"}'), legacy, publicKey));

  const sig = await SignMultiEd25519(raw, privateKey, 'curator', '2025-01-01T00:00:00Z');
  // With an explicit public key, and with the key the kid carries.
  assert.equal(VerifyMultiSignature(raw, sig, publicKey), true);
  assert.doesNotThrow(() => VerifyMultiSignature(raw, sig));
  const other = generateEd25519KeyPair();
  assert.throws(() => VerifyMultiSignature(raw, sig, other.publicKey));
});

test('a signature whose base64url carries stray characters is refused (§7.1.1)', async () => {
  const { privateKey } = generateEd25519KeyPair();
  const raw = '{"title":"x"}';
  const sig = await SignMultiEd25519(raw, privateKey, 'curator', '2025-01-01T00:00:00Z');
  const spaced = { ...sig, sig: `${sig.sig.slice(0, 10)} \n${sig.sig.slice(10)}==` };
  assert.throws(() => VerifyMultiSignature(raw, spaced), /base64url/);
});
