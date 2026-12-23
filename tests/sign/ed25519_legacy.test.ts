import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bytesOf } from '../support/bytes.js';
import { generateEd25519KeyPair } from '../support/keys.js';
import { SignLegacyEd25519, VerifyLegacyEd25519 } from '../../src/sign/index.js';

test('LegacySignVerifyRoundTrip', () => {
  const { privateKey, publicKey } = generateEd25519KeyPair();
  const raw = bytesOf(
    '{"dpVersion":"1.0.0","title":"Test","items":[{"source":"https://example.com/a.html"}]}'
  );
  const legacy = SignLegacyEd25519(raw, privateKey);
  assert.doesNotThrow(() => VerifyLegacyEd25519(raw, legacy, publicKey));
});

test('VerifyLegacyEd25519_errors', () => {
  const { publicKey } = generateEd25519KeyPair();
  assert.throws(() => VerifyLegacyEd25519(bytesOf('{}'), '', publicKey));
  assert.throws(() => VerifyLegacyEd25519(bytesOf('{}'), 'wrong:ab', publicKey));
  assert.throws(() => VerifyLegacyEd25519(bytesOf('{}'), 'ed25519:zz', publicKey));
});

test('VerifyLegacyEd25519_wrongSigLen', () => {
  const { publicKey } = generateEd25519KeyPair();
  assert.throws(() =>
    VerifyLegacyEd25519(
      bytesOf('{"dpVersion":"1.0.0","title":"x","items":[{"source":"https://a"}]}'),
      'ed25519:' + 'ab'.repeat(20),
      publicKey
    )
  );
});
