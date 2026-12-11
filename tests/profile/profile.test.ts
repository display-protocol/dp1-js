// Core Profile and Entity.ref (display-protocol/dp1#68: core/v1.2.0/profile.md, Ref Manifest
// refVersion 1.4.0). Fixtures under tests/fixtures/dp1 are byte copies of the spec's examples.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPrivateKey } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AcceptProfile,
  ChannelBuilder,
  EntityBuilder,
  ErrorCode,
  EthereumAddressToDIDPKH,
  MetadataBuilder,
  NewEd25519Signer,
  NewEthereumSigner,
  ParseAndValidateProfile,
  PayloadHashString,
  RefManifestBuilder,
  SchemaHooks,
  ProfileBuilder,
  ProfileVersion,
  SameDID,
  SignProfile,
  ValidateChannel,
  ValidateEntity,
  ValidateNote,
  ValidatePlaylistItemWithPlaylistsExtension,
  ValidateProfile,
  ValidateProfileSubject,
  VerifiedProfileSigners,
} from '../../src/index.js';
import type { Profile } from '../../src/index.js';
import { ErrValidation } from '../../src/errors.js';

const fixtures = join(__dirname, '../fixtures/dp1');

function jsonFiles(dir: string) {
  return readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => ({ name: f, doc: JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
}

function isValidationError(err: unknown): boolean {
  return err instanceof Error && err.cause === ErrValidation;
}

// Deterministic ed25519 keys from fixed seeds (PKCS#8 DER prefix + 32-byte seed), so the
// signature regression below is byte-stable.
function ed25519Key(seedByte: number) {
  const der = Buffer.concat([
    Buffer.from('302e020100300506032b657004220420', 'hex'),
    Buffer.alloc(32, seedByte),
  ]);
  return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

const subjectSigner = NewEd25519Signer(ed25519Key(1));
const publisherSigner = NewEd25519Signer(ed25519Key(2));
const subjectKid = subjectSigner.sign(Buffer.alloc(32))[0];
const publisherKid = publisherSigner.sign(Buffer.alloc(32))[0];
const ts = '2026-12-10T00:00:00Z';
const now = new Date('2026-12-11T00:00:00Z');

function unsignedProfile(key = subjectKid): Profile {
  return new ProfileBuilder()
    .updated('2026-12-10T00:00:00Z')
    .entity(
      new EntityBuilder()
        .name('Alice Example')
        .key(key)
        .addBiography({ text: 'One paragraph.', source: 'Alice Example' })
    )
    .build();
}

function withSignatures(profile: Profile, ...sigs: NonNullable<Profile['signatures']>): Profile {
  return { ...profile, signatures: [...(profile.signatures ?? []), ...sigs] };
}

// --- fixtures (profile.md §7) ---

test('every dp1 example profile validates', () => {
  const docs = jsonFiles(join(fixtures, 'profiles'));
  assert.equal(docs.length, 2);
  for (const { name, doc } of docs) assert.doesNotThrow(() => ValidateProfile(doc), name);
});

test('every dp1 rejected profile is refused, even as an unsigned draft where it is not about signatures', () => {
  const docs = jsonFiles(join(fixtures, 'profiles/rejected'));
  assert.equal(docs.length, 6);
  for (const { name, doc } of docs) {
    assert.throws(() => ValidateProfile(doc), isValidationError, name);
    if (name !== 'missing-signatures.json')
      assert.throws(
        () => ValidateProfile(doc, { requireSignatures: false }),
        isValidationError,
        name
      );
  }
  // The draft variant drops only the signatures requirement.
  const missing = docs.find(d => d.name === 'missing-signatures.json')!.doc;
  assert.doesNotThrow(() => ValidateProfile(missing, { requireSignatures: false }));
});

test('dp1 playlist item examples: Entity.ref with key passes, ref without key or not a string fails', () => {
  const ok = JSON.parse(
    readFileSync(join(fixtures, 'playlists/items/item-with-entity-ref.json'), 'utf8')
  );
  assert.doesNotThrow(() => ValidatePlaylistItemWithPlaylistsExtension(ok));
  const rejected = jsonFiles(join(fixtures, 'playlists/items/rejected'));
  assert.equal(rejected.length, 2);
  for (const { name, doc } of rejected)
    assert.throws(() => ValidatePlaylistItemWithPlaylistsExtension(doc), isValidationError, name);
});

test('the fixtures exercise only the schema: their placeholder signatures confer nothing', () => {
  const doc = JSON.parse(readFileSync(join(fixtures, 'profiles/self-signed-profile.json'), 'utf8'));
  assert.deepEqual(VerifiedProfileSigners(doc), []);
  const res = AcceptProfile(doc, { entryKey: doc.entity.key, now });
  assert.equal(res.accepted, false);
  assert.equal(!res.accepted && res.reason, 'no-verified-signature');
});

// --- Entity.ref ---

test('EntityBuilder.ref requires key and a URI', () => {
  const e = new EntityBuilder()
    .name('Alice')
    .key(subjectKid)
    .ref('https://a.example/p.json')
    .build();
  assert.equal(e.ref, 'https://a.example/p.json');
  assert.throws(
    () => new EntityBuilder().name('Alice').ref('https://a.example/p.json').build(),
    isValidationError
  );
  assert.throws(
    () => new EntityBuilder().name('Alice').key(subjectKid).ref('not a uri').build(),
    isValidationError
  );
  assert.equal(new EntityBuilder().name('Alice').build().ref, undefined);
});

test('note authors (playlists extension) carry the same ref rule', () => {
  assert.doesNotThrow(() =>
    ValidateNote({ text: 'x', author: { name: 'A', key: subjectKid, ref: 'ipfs://bafy/p.json' } })
  );
  assert.throws(
    () => ValidateNote({ text: 'x', author: { name: 'A', ref: 'ipfs://bafy/p.json' } }),
    isValidationError
  );
});

test('channels: the schema leaves ref unchecked (v1.1.0 Entity), the builder enforces key beside it', () => {
  const channel = {
    id: '9f0e4b1c-2d3a-4e5f-8a7b-6c5d4e3f2a1b',
    slug: 'c',
    title: 'C',
    version: '1.0.0',
    created: ts,
    playlists: ['https://feed.example/p/1'],
    curators: [{ name: 'A', ref: 'https://a.example/p.json' }],
  };
  // dp1 channel.md §3.3: the channels extension still takes Entity from the frozen v1.1.0 Ref
  // Manifest, which does not declare ref.
  assert.doesNotThrow(() => ValidateChannel(channel, { requireSignatures: false }));

  assert.throws(
    () =>
      new ChannelBuilder()
        .slug('c')
        .title('C')
        .addPlaylist('https://feed.example/p/1')
        .addCurator({ name: 'A', ref: 'https://a.example/p.json' })
        .build(),
    isValidationError
  );
  assert.throws(
    () =>
      new ChannelBuilder()
        .slug('c')
        .title('C')
        .addPlaylist('https://feed.example/p/1')
        .publisher({ name: 'P', key: publisherKid, ref: 42 as unknown as string })
        .build(),
    isValidationError
  );
  const ok = new ChannelBuilder()
    .slug('c')
    .title('C')
    .addPlaylist('https://feed.example/p/1')
    .publisher({ name: 'P', key: publisherKid, ref: 'https://p.example/p.json' })
    .build();
  assert.equal(ok.publisher?.ref, 'https://p.example/p.json');

  // An entity nested in links[].authors is checked even when its parent carries no ref.
  const linkWithAuthor = (author: { name: string; key?: string; ref: string }) => ({
    type: 'article',
    url: 'https://example.com/article',
    authors: [author],
  });
  const keyless = linkWithAuthor({ name: 'W', ref: 'https://w.example/p.json' });
  assert.throws(
    () =>
      new ChannelBuilder()
        .slug('c')
        .title('C')
        .addPlaylist('https://feed.example/p/1')
        .publisher({ name: 'P', links: [keyless] } as never)
        .build(),
    isValidationError
  );
  assert.throws(
    () =>
      new ChannelBuilder()
        .slug('c')
        .title('C')
        .addPlaylist('https://feed.example/p/1')
        .addCurator({ name: 'A', links: [keyless] } as never)
        .build(),
    isValidationError
  );
  const nestedOk = new ChannelBuilder()
    .slug('c')
    .title('C')
    .addPlaylist('https://feed.example/p/1')
    .publisher({
      name: 'P',
      links: [linkWithAuthor({ name: 'W', key: publisherKid, ref: 'https://w.example/p.json' })],
    } as never)
    .build();
  assert.equal(nestedOk.publisher?.links?.[0]?.authors?.[0]?.ref, 'https://w.example/p.json');
});

test('RefManifestBuilder defaults refVersion to 1.4.0 when an artist, or a link author, carries ref', () => {
  const withRef = new RefManifestBuilder()
    .metadata(
      new MetadataBuilder()
        .title('T')
        .addArtist(new EntityBuilder().name('A').key(subjectKid).ref('https://a.example/p.json'))
    )
    .build();
  assert.equal(withRef.refVersion, '1.4.0');

  const viaAuthor = new RefManifestBuilder()
    .metadata(
      new MetadataBuilder().title('T').addArtist(
        new EntityBuilder().name('A').addLink({
          type: 'article',
          url: 'https://news.example/a',
          authors: [{ name: 'W', key: publisherKid, ref: 'https://w.example/p.json' }],
        })
      )
    )
    .build();
  assert.equal(viaAuthor.refVersion, '1.4.0');

  const withoutRef = new RefManifestBuilder()
    .metadata(
      new MetadataBuilder().title('T').addArtist(new EntityBuilder().name('A').key(subjectKid))
    )
    .build();
  assert.equal(withoutRef.refVersion, '1.2.0');
});

// --- Profile document ---

test('ProfileBuilder emits the unsigned draft with the current profileVersion', () => {
  const p = unsignedProfile();
  assert.equal(p.profileVersion, ProfileVersion);
  assert.equal(p.entity.key, subjectKid);
  assert.equal(p.signatures, undefined);
  assert.ok(
    Date.parse(new ProfileBuilder().entity({ name: 'A', key: subjectKid }).build().updated)
  );
});

test('ProfileBuilder refuses an entity without key, with role, or with ref', () => {
  assert.throws(() => new ProfileBuilder().entity({ name: 'A' }).build(), isValidationError);
  assert.throws(
    () => new ProfileBuilder().entity({ name: 'A', key: subjectKid, role: 'artist' }).build(),
    isValidationError
  );
  assert.throws(
    () =>
      new ProfileBuilder()
        .entity({ name: 'A', key: subjectKid, ref: 'https://a.example/p.json' })
        .build(),
    isValidationError
  );
  assert.throws(() => ValidateProfileSubject({ name: 'A' }), isValidationError);
  assert.doesNotThrow(() => ValidateProfileSubject({ name: 'A', key: subjectKid }));
  // The plain Entity validator still allows role on a referring entry.
  assert.doesNotThrow(() => ValidateEntity({ name: 'A', role: 'artist' }));
});

test('ParseAndValidateProfile returns the signed profile and codes a schema failure', () => {
  const doc = readFileSync(join(fixtures, 'profiles/self-signed-profile.json'), 'utf8');
  assert.equal(ParseAndValidateProfile(doc).profileVersion, '0.1.0');
  assert.equal(SchemaHooks.ProfileSchemaValidate, ValidateProfile);
  const missingKey = readFileSync(join(fixtures, 'profiles/rejected/entity-missing-key.json'));
  assert.throws(
    () => ParseAndValidateProfile(missingKey),
    (err: unknown) => (err as { code?: string }).code === ErrorCode.ProfileInvalid
  );
});

// --- Signing (DP-1 §7.1.1 over the profile without signatures) ---

test('profile payload hash and ed25519 signature are byte-stable', () => {
  const p = unsignedProfile();
  const sig = SignProfile(p, subjectSigner, 'subject', ts);
  assert.equal(sig.kid, subjectKid);
  assert.equal(sig.payload_hash, PayloadHashString(JSON.stringify(p)));
  // Regression pins: the JCS bytes of this exact profile, and the deterministic signature.
  assert.equal(
    sig.payload_hash,
    'sha256:98961b61868e5a7c1f955b59107fcc54cce8b6d1dea72b30f4d00b1c539bed2d'
  );
  assert.equal(
    sig.sig,
    'x2S1UHeZyU5rrEW-nj3SVKFY9oJJ03u3EIX7XoBSS4itT_ImyC0HGCddNC4BcUYecnzY4C7CGdNBAqhP3eKsBg'
  );
  // Signatures already present are outside the signed bytes.
  const signed = withSignatures(p, sig);
  assert.equal(
    SignProfile(signed, publisherSigner, 'publisher', ts).payload_hash,
    sig.payload_hash
  );
});

test('SignProfile refuses profile-foreign roles and a "subject" signature from another key', () => {
  const p = unsignedProfile();
  assert.throws(() => SignProfile(p, subjectSigner, 'curator' as 'subject', ts), /not allowed/);
  assert.throws(() => SignProfile(p, publisherSigner, 'subject', ts), /entity\.key/);
});

// --- Acceptance (profile.md §4.2–§4.4) ---

test('a profile signed by its subject is accepted for an entry with that key', () => {
  const p = unsignedProfile();
  const signed = withSignatures(p, SignProfile(p, subjectSigner, 'subject', ts));
  assert.doesNotThrow(() => ValidateProfile(signed));
  const res = AcceptProfile(JSON.stringify(signed), { entryKey: subjectKid, now });
  assert.equal(res.accepted, true);
  assert.ok(res.accepted);
  assert.equal(res.trust, 'subject');
  assert.equal(res.signer, subjectKid);
  assert.deepEqual(res.profile, signed);
});

test('a publisher signature counts only when the consumer trusts that publisher', () => {
  const p = unsignedProfile();
  const signed = withSignatures(p, SignProfile(p, publisherSigner, 'publisher', ts));
  const untrusted = AcceptProfile(signed, { entryKey: subjectKid, now });
  assert.equal(!untrusted.accepted && untrusted.reason, 'no-counted-signer');
  assert.deepEqual(untrusted.verifiedSigners, [publisherKid]);

  const trusted = AcceptProfile(signed, {
    entryKey: subjectKid,
    trustedPublishers: [publisherKid],
    now,
  });
  assert.ok(trusted.accepted);
  assert.equal(trusted.trust, 'publisher');
  assert.equal(trusted.signer, publisherKid);
});

test('the role a signature claims grants nothing: trust goes by kid', () => {
  const p = unsignedProfile();
  // A publisher signature labelled "publisher" by the subject's own key is still the subject's.
  const signed = withSignatures(p, SignProfile(p, subjectSigner, 'publisher', ts));
  const res = AcceptProfile(signed, { entryKey: subjectKid, now });
  assert.ok(res.accepted);
  assert.equal(res.trust, 'subject');
});

test('the subject is preferred over a trusted publisher when both signed', () => {
  const p = unsignedProfile();
  const signed = withSignatures(
    p,
    SignProfile(p, publisherSigner, 'publisher', ts),
    SignProfile(p, subjectSigner, 'subject', ts)
  );
  const res = AcceptProfile(signed, {
    entryKey: subjectKid,
    trustedPublishers: [publisherKid],
    now,
  });
  assert.ok(res.accepted);
  assert.equal(res.trust, 'subject');
  assert.deepEqual(res.verifiedSigners, [publisherKid, subjectKid]);
});

test('a profile about another subject is refused, whoever signed it', () => {
  const p = unsignedProfile(publisherKid);
  const signed = withSignatures(p, SignProfile(p, publisherSigner, 'subject', ts));
  const res = AcceptProfile(signed, {
    entryKey: subjectKid,
    trustedPublishers: [publisherKid],
    now,
  });
  assert.equal(!res.accepted && res.reason, 'subject-mismatch');
});

test('a signature that does not verify is ignored, not fatal', () => {
  const p = unsignedProfile();
  const good = SignProfile(p, subjectSigner, 'subject', ts);
  const forged = { ...SignProfile(p, publisherSigner, 'publisher', ts), kid: subjectKid };
  const unknownAlg = { ...good, alg: 'ecdsa-p256' as const };
  const signed = withSignatures(p, forged, unknownAlg, good);
  assert.deepEqual(VerifiedProfileSigners(signed), [subjectKid]);
  assert.ok(AcceptProfile(signed, { entryKey: subjectKid, now }).accepted);

  const onlyForged = withSignatures(p, forged);
  const res = AcceptProfile(onlyForged, { entryKey: subjectKid, now });
  assert.equal(!res.accepted && res.reason, 'no-verified-signature');
});

test('editing a signed profile breaks its signature', () => {
  const p = unsignedProfile();
  const signed = withSignatures(p, SignProfile(p, subjectSigner, 'subject', ts));
  const edited = { ...signed, entity: { ...signed.entity, name: 'Mallory' } };
  const res = AcceptProfile(edited, { entryKey: subjectKid, now });
  assert.equal(!res.accepted && res.reason, 'no-verified-signature');
});

test('an entry without key never accepts a profile', () => {
  const p = unsignedProfile();
  const signed = withSignatures(p, SignProfile(p, subjectSigner, 'subject', ts));
  for (const entryKey of [undefined, '']) {
    const res = AcceptProfile(signed, { entryKey, now });
    assert.equal(!res.accepted && res.reason, 'entry-has-no-key');
  }
});

test('an invalid profile is refused as a result, not an exception', () => {
  for (const bad of ['{not json', JSON.stringify({ profileVersion: '0.1.0' })]) {
    const res = AcceptProfile(bad, { entryKey: subjectKid, now });
    assert.equal(!res.accepted && res.reason, 'schema');
  }
});

test('a profile dated more than five minutes ahead is refused', () => {
  const p = { ...unsignedProfile(), updated: '2026-12-11T00:06:00Z' };
  const signed = withSignatures(p, SignProfile(p, subjectSigner, 'subject', ts));
  const res = AcceptProfile(signed, { entryKey: subjectKid, now });
  assert.equal(!res.accepted && res.reason, 'updated-in-future');
  const within = { ...unsignedProfile(), updated: '2026-12-11T00:04:00Z' };
  const signedWithin = withSignatures(within, SignProfile(within, subjectSigner, 'subject', ts));
  assert.ok(AcceptProfile(signedWithin, { entryKey: subjectKid, now }).accepted);
});

test('eip191: a wallet subject signs as did:pkh, and the entry key matches whatever its address case', () => {
  const priv = Buffer.alloc(32, 7);
  const wallet = NewEthereumSigner(priv, 1);
  const kid = wallet.sign(Buffer.alloc(32))[0];
  const p = unsignedProfile(kid);
  const signed = withSignatures(p, SignProfile(p, wallet, 'subject', ts));
  const lower = `did:pkh:eip155:1:${kid.split(':')[4].toLowerCase()}`;
  const res = AcceptProfile(signed, { entryKey: lower, now });
  assert.ok(res.accepted);
  assert.equal(res.trust, 'subject');
  assert.equal(kid, EthereumAddressToDIDPKH(kid.split(':')[4], 1));
});

test('SameDID compares strings, except a did:pkh:eip155 address', () => {
  const a = 'did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  assert.ok(SameDID(a, 'did:pkh:eip155:1:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'));
  assert.ok(!SameDID(a, 'did:pkh:eip155:8453:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed'));
  assert.ok(!SameDID(subjectKid, subjectKid.toLowerCase()));
  assert.ok(!SameDID('did:web:example.com:a', 'did:web:example.com:A'));
  assert.ok(!SameDID('', ''));
});
