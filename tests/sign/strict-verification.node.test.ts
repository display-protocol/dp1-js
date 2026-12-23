// Documents DP-1 §7.1 and RFC 8785 call invalid, and that dp1-js 2.12.0 verified. The fixtures are
// the vectors of the 2026-12-23 cross-SDK signature audit, signed with real keys.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicKey } from 'node:crypto';
import {
  AcceptProfile,
  JcsTransform,
  NewEd25519Signer,
  PayloadHashString,
  SignMulti,
  SignProfile,
  VerifiedProfileSigners,
  VerifyLegacySignatureJSON,
  VerifyMultiSignature,
  VerifyPlaylistSignatures,
  verifyPlaylist,
} from '../../src/index.js';
import { generateEd25519KeyPair } from '../support/keys.js';

const vector = (name: string) =>
  readFileSync(new URL(`../fixtures/signature-vectors/${name}.json`, import.meta.url), 'utf8');

// The audit's legacy trust key (public half only).
const legacyKey = createPublicKey({
  key: Buffer.from(
    '302a300506032b6570032100e559a79f99a9a8033f9fdce32c74fbeb7e8a6c68ab0d6e0f484ee27597b05cc9',
    'hex'
  ),
  format: 'der',
  type: 'spki',
});

test('the control vectors still verify', () => {
  assert.equal(VerifyPlaylistSignatures(vector('b01-ed25519-curator'))[0], true);
  assert.ok(VerifyLegacySignatureJSON(vector('f01-legacy-valid-trusted'), [legacyKey]));
});

test.each([
  'e01-sig-padded',
  'e02-sig-std-base64',
  'e03-sig-with-junk-chars',
  'e04-sig-with-newline',
  'h09-number-overflow-1e400',
  'h15-lone-surrogate',
  'h20-signed-null-served-1e400',
  'h21-signed-ufffd-served-lone-surrogate',
])('%s is refused', name => {
  const raw = vector(name);
  const [ok, failed] = VerifyPlaylistSignatures(raw);
  assert.equal(ok, false);
  assert.equal(failed?.length, 1);
  assert.throws(() => VerifyMultiSignature(raw, JSON.parse(raw).signatures[0]));
});

test('a 0x-prefixed legacy signature is refused', () => {
  assert.throws(
    () => VerifyLegacySignatureJSON(vector('f06-legacy-0x-hex'), [legacyKey]),
    /invalid signature/
  );
});

test('sig that is not a string is refused', () => {
  const raw = vector('b01-ed25519-curator');
  const sig = JSON.parse(raw).signatures[0];
  for (const value of [undefined, null, 1, [sig.sig]])
    assert.throws(() => VerifyMultiSignature(raw, { ...sig, sig: value }), /base64url/);
});

test('a non-finite number or a lone surrogate cannot be canonicalized, hashed or signed', () => {
  const signer = NewEd25519Signer(generateEd25519KeyPair().privateKey);
  for (const [raw, message] of [
    ['{"a":1e400}', /non-finite/],
    ['{"a":[-1e400]}', /non-finite/],
    ['{"a":"\\ud800"}', /lone surrogate/],
    ['{"a":"\\udc00x"}', /lone surrogate/],
    ['{"\\ud800":1}', /lone surrogate/],
  ] as const) {
    assert.throws(() => JcsTransform(raw), message);
    assert.throws(() => PayloadHashString(raw), message);
    assert.throws(() => SignMulti(raw, signer, 'curator', '2026-01-01T00:00:00Z'), message);
  }
  // A surrogate pair is one well-formed character.
  assert.doesNotThrow(() => JcsTransform('{"a":"\\ud83d\\ude00"}'));
});

test('a document handed over as an object is refused too, not rewritten to null', async () => {
  const { privateKey, publicKey } = generateEd25519KeyPair();
  const signed = { title: 't', y: null as number | null };
  const signature = SignMulti(
    JSON.stringify(signed),
    NewEd25519Signer(privateKey),
    'curator',
    '2026-01-01T00:00:00Z'
  );
  const served = { ...signed, y: Infinity, signatures: [signature] };
  await assert.rejects(verifyPlaylist(served, publicKey), /non-finite/);
});

test('the profile paths refuse a non-finite number', () => {
  const signer = NewEd25519Signer(generateEd25519KeyPair().privateKey);
  const entity = { id: '385f79b6-a45f-4c1c-8080-e93a192adccc', name: 'n' };
  const profile = { extra: Infinity, entity };
  assert.throws(
    () => SignProfile(profile as never, signer, 'publisher', '2026-01-01T00:00:00Z'),
    /non-finite/
  );
  assert.deepEqual(VerifiedProfileSigners(profile as never), []);
  const result = AcceptProfile(profile as never, { entryId: entity.id });
  assert.equal(result.accepted, false);
});
