import { test } from 'vitest';
import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519.js';
import {
  CheckChainIDs,
  computeActiveSet,
  ErrDynamicQueryUnknownProfile,
  ErrNoLegacySignature,
  ErrNoTrustedKeys,
  ErrSigInvalid,
  nextDisplayAt,
  PlaylistBuilder,
  PlaylistItemBuilder,
  ProfileHTTPSJSONV1,
  SignLegacyEd25519,
  SignMultiEd25519,
  SignMultiEIP191,
  ValidatePlaylistByFields,
  VerifyLegacySignatureJSON,
  VerifyPlaylistSignatures,
} from '../src/index.js';
import type { DP1Playlist, DP1PlaylistItem, Signature } from '../src/index.js';

const seed = (byte: number) => new Uint8Array(32).fill(byte);
const jwk = (byte: number) => ({
  key: {
    kty: 'OKP',
    crv: 'Ed25519',
    x: btoa(String.fromCharCode(...ed25519.getPublicKey(seed(byte))))
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_'),
  },
  format: 'jwk',
});
const pkcs8 = (byte: number) =>
  `302e020100300506032b657004220420${byte.toString(16).padStart(2, '0').repeat(32)}`;

function playlist(): DP1Playlist {
  const item: DP1PlaylistItem = new PlaylistItemBuilder()
    .source('https://example.com/work.html')
    .displayAt('2026-07-21T00:00:00Z')
    .renditions([
      { uri: 'https://example.com/work.m3u8', mediaType: 'application/vnd.apple.mpegurl' },
    ])
    .build();
  return new PlaylistBuilder().title('public api').addItem(item).build();
}

test('a playlist with renditions is built, signed with every verifiable algorithm and verified', async () => {
  const unsigned = playlist();
  const raw = JSON.stringify(unsigned);
  const ts = '2026-07-21T00:00:00Z';
  const signatures = [
    await SignMultiEd25519(raw, pkcs8(1), 'curator', ts),
    await SignMultiEIP191(raw, seed(2), 1, 'feed', ts),
  ] as Signature[];
  const signed = JSON.stringify({ ...unsigned, signatures });

  ValidatePlaylistByFields(signed);
  assert.deepEqual(VerifyPlaylistSignatures(signed), [true, null, null]);
  assert.equal(JSON.parse(signed).items[0].renditions.length, 1);
});

test('the schedule and network helpers take what the builders return', () => {
  const built = playlist();
  const active: DP1PlaylistItem[] = computeActiveSet(built, new Date('2026-07-22T00:00:00Z'));
  assert.equal(active.length, 1);
  assert.equal(
    nextDisplayAt(built, new Date('2026-07-20T00:00:00Z'))?.toISOString(),
    '2026-07-21T00:00:00.000Z'
  );
  assert.deepEqual(CheckChainIDs(built), []);
  assert.equal(ProfileHTTPSJSONV1, 'https-json-v1');
  assert.ok(ErrDynamicQueryUnknownProfile instanceof Error);
});

test('VerifyLegacySignatureJSON returns the trusted key that signed', () => {
  const raw = JSON.stringify(playlist());
  const signed = JSON.stringify({ ...playlist(), signature: '' });
  const doc = { ...JSON.parse(raw), signature: SignLegacyEd25519(raw, pkcs8(1)) };
  const signer = jwk(1);

  assert.equal(VerifyLegacySignatureJSON(JSON.stringify(doc), [jwk(3), signer]), signer);
  assert.throws(() => VerifyLegacySignatureJSON(JSON.stringify(doc), [jwk(3)]), ErrSigInvalid);
  assert.throws(
    () => VerifyLegacySignatureJSON(JSON.stringify({ ...doc, title: 'changed' }), [signer]),
    ErrSigInvalid
  );
  assert.throws(() => VerifyLegacySignatureJSON(JSON.stringify(doc), []), ErrNoTrustedKeys);
  assert.throws(() => VerifyLegacySignatureJSON(raw, []), ErrNoLegacySignature);
  assert.throws(() => VerifyLegacySignatureJSON(signed, [signer]), ErrNoLegacySignature);
  assert.throws(() => VerifyLegacySignatureJSON(JSON.stringify(doc), [signer, 'not a key']));
});
