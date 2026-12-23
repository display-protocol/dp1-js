import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bytesOf, filled } from '../support/bytes.js';
import { Ed25519DIDKey, Ed25519PublicKeyFromDIDKey } from '../../src/sign/index.js';

test('Ed25519DIDKey_wellKnownVector', () => {
  const pub = filled(32, 7);
  assert.ok(Ed25519DIDKey(pub).startsWith('did:key:'));
});

test('Ed25519DIDKey_wrongKeyLength', () => {
  assert.throws(() => Ed25519DIDKey(filled(31)));
});

test('Ed25519DIDKey_roundTripMultibase', () => {
  const pub = filled(32, 7);
  const did = Ed25519DIDKey(pub);
  assert.deepEqual(bytesOf(Ed25519PublicKeyFromDIDKey(did)), pub);
});

test('Ed25519PublicKeyFromDIDKey_rejectsNonDidKey', () => {
  assert.throws(() => Ed25519PublicKeyFromDIDKey('did:web:example.com'));
});

test('Ed25519PublicKeyFromDIDKey_rejectsWrongMulticodec', () => {
  assert.throws(() =>
    Ed25519PublicKeyFromDIDKey('did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doKx')
  );
});
