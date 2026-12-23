# dp1-js

[![Lint](https://github.com/display-protocol/dp1-js/actions/workflows/lint.yml/badge.svg)](https://github.com/display-protocol/dp1-js/actions/workflows/lint.yml)
[![Test](https://github.com/display-protocol/dp1-js/actions/workflows/test.yml/badge.svg)](https://github.com/display-protocol/dp1-js/actions/workflows/test.yml)

JavaScript SDK for the [DP-1 protocol](https://github.com/display-protocol/dp1) — Node, web browsers and Cloudflare Workers from one package — kept intentionally dependency-light.

## Overview

`dp1-js` provides parsing, validation, canonicalization, hashing, and signing helpers for DP-1 playlists, playlist groups, ref manifests, and Feral File channel documents.

It runs on Node.js 22+, in web browsers and on Cloudflare Workers from the same build, and ships dual ESM/CJS entrypoints through the package root. It imports no Node built-in and compiles no schema at runtime (see [Runtimes](#runtimes-node-browsers-cloudflare-workers)).

## Features

- Parse and validate DP-1 playlist, ref manifest, and channel documents (plus deprecated playlist-group, see below).
- Schema-validate unsigned drafts via `Validate*` helpers (`requireSignatures: false`).
- Build DP-1 documents and leaf structures with fluent builders backed by AJV schemas, precompiled so no schema is compiled at runtime.
- Canonicalize signing payloads using RFC 8785-style JSON canonicalization.
- Compute and verify payload hashes and signatures (Ed25519, and EIP-191 wallet signatures).
- Merge display preferences with DP-1 resolution order, including `imageRendering`.
- Resolve playlist `displayAt` schedules into an active playback set and next timer.
- Draft content-rating extension support (`contentRating` / `contentReasons`), with an open vocabulary — an unrecognized rating is unrated, never rejected.

## Install

```bash
npm install dp1-js
```

## Quick Start

### Build a playlist and validate unsigned

```ts
import { PlaylistBuilder, PlaylistItemBuilder, NoteBuilder } from 'dp1-js';

const playlist = new PlaylistBuilder()
  .title('Draft show')
  .addItem(new PlaylistItemBuilder().source('https://example.com/a.html'))
  .note(new NoteBuilder().text('Intermission').durationSeconds(20))
  .build();
```

`build()` schema-validates an unsigned document (`requireSignatures: false`). Required fields still must be set — omitting `title` / channel `slug` fails AJV. When omitted, document builders generate stable `id` and `created` on first `build()` (persisted on the builder). Document builders also cover playlist groups, channels, and ref manifests.

`format: uri` follows AJV/`ajv-formats` (absolute URIs, including non-`http(s)` schemes). Runtime fetch policies (for example dynamicQuery) may still reject non-HTTP endpoints.

### Parse and validate a playlist

```ts
import { ParseAndValidatePlaylist } from 'dp1-js';

const rawPlaylist = JSON.stringify({
  dpVersion: '1.1.0',
  title: 'Example Playlist',
  items: [
    {
      source: 'https://example.com/artwork.html',
    },
  ],
  signatures: [
    {
      alg: 'ed25519',
      kid: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK',
      ts: '2025-01-01T00:00:00Z',
      payload_hash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      role: 'curator',
      sig: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
  ],
});

const playlist = ParseAndValidatePlaylist(rawPlaylist);

console.log(playlist.title);
```

### Parse and validate a channel

```ts
import { ParseAndValidateChannel } from 'dp1-js';

const rawChannel = JSON.stringify({
  id: '385f79b6-a45f-4c1c-8080-e93a192adccc',
  slug: 'example-channel',
  title: 'Example Channel',
  version: '1.0.0',
  created: '2025-01-01T00:00:00Z',
  playlists: ['https://example.com/playlist-1.json'],
  signatures: [
    {
      alg: 'ed25519',
      kid: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK',
      ts: '2025-01-01T00:00:00Z',
      payload_hash: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      role: 'feed',
      sig: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
  ],
});

const channel = ParseAndValidateChannel(rawChannel);

console.log(channel.title);
```

### Sign and verify a playlist (legacy v1.0.x)

`ParseAndValidatePlaylist` requires either a v1.1.0 `signatures` array or a legacy v1.0.x `signature` field. Use `ValidatePlaylist(raw, { requireSignatures: false })` to schema-validate an unsigned draft before signing. Signing helpers operate on the **unsigned** JSON payload (without signature fields):

```ts
import { signDP1Playlist, verifyPlaylistSignature } from 'dp1-js';

const rawPlaylist = JSON.stringify({
  dpVersion: '1.0.0',
  title: 'Example Playlist',
  items: [
    {
      source: 'https://example.com/artwork.html',
    },
  ],
});

const privateKey = '0x...'; // PKCS#8 DER as hex or base64, DER bytes, or a KeyObject
const publicKey = '-----BEGIN PUBLIC KEY-----\n...'; // PEM, a DER/JWK descriptor, or a KeyObject

const signature = signDP1Playlist(rawPlaylist, privateKey);

verifyPlaylistSignature(rawPlaylist, signature, publicKey);

console.log(signature);
console.log('Signature verified');
```

For v1.1.0 multi-signature documents, use `SignMultiEd25519` / `VerifyPlaylistSignatures` from the signing API after schema-validating the unsigned payload (`ValidatePlaylist(raw, { requireSignatures: false })`).

### Sign with a browser wallet (EIP-191)

A wallet answers asynchronously, so use `SignMultiAsync` (or `SignProfileAsync` for a Profile)
with `NewEthereumWalletSigner(address, chainID, signMessage)`. `signMessage` receives the 32-byte
digest and must sign those bytes with `personal_sign`, not their hex text:

```ts
import { NewEthereumWalletSigner, SignMultiAsync } from 'dp1-js';

const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' });
const signer = NewEthereumWalletSigner(address, 1, message =>
  window.ethereum.request({
    method: 'personal_sign',
    params: [`0x${Array.from(message, b => b.toString(16).padStart(2, '0')).join('')}`, address],
  })
);
const signature = await SignMultiAsync(
  unsignedPlaylist,
  signer,
  'curator',
  new Date().toISOString()
);
```

With viem, `signMessage` is `message => walletClient.signMessage({ account, message: { raw: message } })`;
with ethers, `message => ethersSigner.signMessage(message)`. The signature is checked against
`address` before it is returned: a different account, or a contract wallet (EIP-1271), throws
`ErrSigInvalid`. A rejected prompt passes the wallet's error through.

A legacy-signed document can be checked against every key you trust in one call; it returns the
key that signed:

```ts
import { VerifyLegacySignatureJSON } from 'dp1-js';

const signer = VerifyLegacySignatureJSON(raw, [curatorPublicKey, feedPublicKey]);
```

It throws `ErrNoLegacySignature`, `ErrNoTrustedKeys` or `ErrSigInvalid`. It does not look at
`signatures[]`; verify those with `VerifyPlaylistSignatures`. The SDK verifies `ed25519` and
`eip191` entries; `ecdsa-secp256k1` and `ecdsa-p256` fail closed until the spec states their
encoding (`RegisterVerifier` lets you supply your own).

### Schedule playback with `displayAt`

When at least one playlist item includes `displayAt`, only the current release window should play. Use these helpers to filter items and arm a timer for the next release:

```ts
import { computeActiveSet, nextDisplayAt, parseDisplayAt } from 'dp1-js';

const playlist = {
  dpVersion: '1.1.0',
  title: 'Daily',
  items: [
    { source: 'https://example.com/intro.html' },
    { source: 'https://example.com/day1.html', displayAt: '2026-07-21T00:00:00' },
    { source: 'https://example.com/day2.html', displayAt: '2026-07-22T00:00:00' },
    { source: 'https://example.com/day3.html', displayAt: '2026-07-23T00:00:00' },
  ],
};

const now = new Date('2026-07-22T10:00:00Z');
const active = computeActiveSet(playlist, now, 'Asia/Bangkok');
const next = nextDisplayAt(playlist, now, 'Asia/Bangkok');
const release = parseDisplayAt('2026-07-22T00:00:00', 'Asia/Bangkok');

console.log(active.map(item => item.source));
console.log(next?.toISOString());
console.log(release.toISOString());
```

Timezone rules (Playlist Extension §3.5.2):

- With `Z` or a colon offset (`+07:00`) → absolute instant
- Without timezone → display-locale wall time (`localTimezone`, or the device timezone)
- Date-only (`2026-07-21`) and compact offsets (`+0700`) are **not** accepted
- DST gap → first valid local instant after the gap; fold → earlier of the two instants

`parseDisplayAt` throws on malformed input. `computeActiveSet` / `nextDisplayAt` skip unresolvable `displayAt` values (not eligible, not a timer candidate) per §3.5.5.

## API Notes

- `parseDP1Playlist(json, options?)` returns a `{ playlist, error }` result for already-parsed JSON input. Like `parsePlaylist` and `ParseAndValidatePlaylist`, it validates against the published schema the playlist's fields require: core only, the playlists extension (any of its fields, or an empty `items` list, which needs `dynamicQuery`), the draft content-rating extension, or both — the same rule `PlaylistBuilder.build()` applies (same `requireSignatures` option and default as `ValidatePlaylist`). `parsePlaylist`, `parseChannel`, `parseRefManifest`, `parseEntity` and `parsePlaylistsExtension` validate the same way and throw on schema violations (only the playlist and channel ones take `requireSignatures`). To parse unsigned drafts pass `{ requireSignatures: false }`.
- `DurationForItem(defaults, item)` and `LicenseForItem(defaults, item)` resolve an item's `duration` / `license` with fallback to `defaults` (spec §2 inheritance); `DisplayForItem` merges `interaction.mouse` flag by flag at every layer, so an item or override can set a flag to `false` over an inherited `true`, and a ref manifest changes only the flags it names. An explicit `keyboard: []` at any layer replaces the inherited key list (no keys allowed).
- `VerifyMultiSignaturesJSON(raw, policy?)` (and the `VerifyPlaylistSignatures` / `VerifyChannelSignatures` wrappers) prove integrity only unless a `VerifyPolicy` is passed: `trustedKids` (at least one signature from a listed kid must verify; valid signatures from other kids are ignored) and `rejectFutureTimestamps` (`now`, `maxClockSkewMs`). A document that passes without a policy may have been re-signed by anyone. There is deliberately no role policy: a signature's `role` and `ts` are not covered by what it signs (the digest is over the document body only), so they are not a trust signal and a player must express its §7.1.1 requirement through `trustedKids`. `ecdsa-secp256k1` and `ecdsa-p256` signatures have no verifier and fail closed with `ErrUnsupportedAlg`; `SignMulti*` rejects roles outside the spec enum; `RolePublisher` is accepted only with the trailing `kind` argument `'channel'`.
- `PlaylistItemsFromDynamicQuery` / `ResolveDynamicQuery` discard a response item that is not a valid PlaylistItem and return the valid ones (playlists extension §4.6.2). Each discarded item is reported to `opts.onInvalidItem(error, index)`, or to `console.warn` when that is not set. A response that cannot be read as an item list (bad JSON, missing `itemsPath`, GraphQL errors) still throws. Every `{{…}}` in the query must be replaced by a supplied parameter or the query is skipped, and every redirect target (at most 5) is held to the same endpoint policy as the first URL; a browser follows redirects itself, so there only the final address is checked.
- `ValidatePlaylist(data, options?)` runs AJV against the core playlist schema. `requireSignatures` defaults to `true`; set `false` for unsigned drafts. Accepts bytes (`Uint8Array`, so a `Buffer` too), a JSON string, or a parsed object.
- `ValidateChannel` and `ValidatePlaylistWithPlaylistsExtension` use the same `requireSignatures` option, as does the deprecated `ValidatePlaylistGroup`.
- Leaf helpers such as `ValidateNote`, `ValidateEntity`, `ValidateDisplayPrefs`, `ValidateProvenanceBlock`, `ValidateLocalizedMetadata`, and `ValidateRefManifest` run AJV against the matching schema / `$defs` (builders use these on `build()`).
- `PlaylistItemBuilder` carries the playlists-extension item fields (`.note()`, `.displayAt()`, `.inlineManifest(manifest | RefManifestBuilder)`, `.renditions()` / `.addRendition({ uri, mediaType })` — other encodings of the same work, §3.9; `source` stays the default) and the draft content-rating extension fields (`.contentRating()`, `.contentReasons()` / `.addContentReason()`). Setting any of these validates the item against the narrowest composed schema the fields require — playlists-extension alone, content-rating alone, or both together — instead of core alone, so a malformed inline manifest or rating fails at `build()`. `contentRating` is open-vocabulary (`isKnownContentRating` from the content-rating extension module branches on the values this SDK defines, `'general'` / `'mature'`, without rejecting an unfamiliar one).
- `PlaylistBuilder` likewise carries `.openAt()` (when the playlist's own subject became public — distinct from §3.5 `displayAt` scheduling), `.links()` / `.addLink(Link)` (editorial content about the playlist), `.visibility()` (`'public'` the default, or `'unlisted'`), and `.satellites()` / `.addSatellite(Satellite)` (draft §3.8, dp1#63: smaller playlists — a burn record, a memento run, a catalog or launch-party edition — named on this playlist and rendered as a labeled section of its page; each stays a complete, independent playlist and a member of `channel.playlists[]` in its own right) alongside the existing playlists-extension fields.
- `RefManifestBuilder` covers the whole manifest: `.metadata(MetadataBuilder)`, `.controls(ControlsBuilder)`, and `.i18n({ locale: LocalizedMetadataBuilder })` / `.addLocalized(locale, …)`. The `i18n` write sites take `LocalizedMetadataOverride` — `LocalizedMetadata` with `artists` / `tags` / `thumbnails` closed off — so a full `Metadata` value cannot stand in for a locale override; reading back gives you a plain `LocalizedMetadata`. `.refVersion()` defaults to the lowest version the document's own fields need: `'1.2.0'` when any of `metadata.medium`, `controls.permissions`, or `controls.display.imageRendering` is set, else `'1.1.0'` when an artist carries a profile field, else `'0.1.0'`; an explicit call always wins.
- `MetadataBuilder` has `.artists()` / `.addArtist()`, `.medium(MediumBuilder)` (what the work is made of: a catalog-filterable `type` plus `details` display lines), and `.thumbnails()` / `.addThumbnail(key, …)`. `EntityBuilder` is the one builder for every DP-1 `Entity` — an artist, a curator, a channel publisher, or a note's author (dp1 registry 1.0.9 Entity consolidation) — covering `.alias()` (the name they go by; show `alias`, else `name`, else `key`; `name` is the full name), `.role()`, `.location()`, `.addresses()` / `.addAddress()`, `.avatar()`, `.biographies()` / `.addBiography()`, `.links()` / `.addLink()`; `.key()` is optional (no longer required) and `.url()` is deprecated in favour of a `links` entry of type `website` or `profile`. `ArtistBuilder` is `EntityBuilder` under another name — `Artist` is an alias of `Entity` on the wire — kept so `metadata.artists[]` usage reads naturally. `LocalizedMetadataBuilder` covers the three localizable fields (`title`, `description`, `creditLine`).
- `ControlsBuilder.permissions()` / `.addPermission()` lists the device capabilities a work needs (`'camera'`, `'microphone'`); `DisplayPrefsBuilder` and `DisplayControlsBuilder` both gain `.imageRendering('auto' | 'pixelated')`, resolved by `DisplayForItem` in the same precedence order as every other display field. `ContractBuilder.seriesId()` accepts a `number` or a decimal `string` (`^[0-9]+$`) for an id too large for a JSON number to hold exactly — the same reason `tokenId` is a string. `NoteBuilder` gains `.title()` and `.author(Entity | EntityBuilder)`.
- Leaf builders (`NoteBuilder`, `DisplayPrefsBuilder`, …) and document builders (`PlaylistBuilder`, `ChannelBuilder`, `RefManifestBuilder`, `PlaylistItemBuilder`, and the deprecated `PlaylistGroupBuilder`) are exported from the package root. Builder `Playlist`/`PlaylistItem` draft shapes stay internal to avoid colliding with the looser parse types exported as `Playlist` / `PlaylistItem`.
- `ParseAndValidatePlaylist(data)` and `ParseAndValidateChannel(data)` accept raw JSON as bytes (`Uint8Array` / `Buffer`) or a string and require signatures (multi-sig or legacy).
- `signDP1Playlist(raw, privateKey)` returns a legacy `ed25519:<hex>` signature string for v1.0.x playlists.
- `verifyPlaylistSignature(raw, signature, publicKey)` throws if verification fails.
- `SignMultiEIP191(raw, privateKey, chainID, role, ts)` signs with `personal_sign` semantics and emits the Ethereum-standard 65-byte `r || s || v` signature (`v` = 27/28), base64url-encoded, with a `did:pkh:eip155:<chainID>:<address>` `kid`. Verification accepts `v` of either 27/28 (wallets) or 0/1 (`dp1-go`), so signatures interoperate with wallets and the Go reference in both directions.
- Verification refuses what DP-1 §7.1 and RFC 8785 call invalid: a `sig` that is not unpadded base64url (no `=`, `+`, `/`, whitespace or other characters), a legacy signature that is not `ed25519:<hex>` (no `0x`), and a document holding a non-finite number (`1e400`) or a lone surrogate. Canonicalization, hashing and signing throw on the last two.
- `ParseDPVersion(version)` is available for version parsing and major-version checks.
- **Networks (DP-1 v1.2.0 §6).** `provenance.contract.chain` names a family (`evm`, `tezos`, …), never a network; `chainId`, a [CAIP-2](https://chainagnostic.org/CAIPs/caip-2) chain id, names the network. `ContractBuilder.chainId('eip155:42161')` and `DependencyBuilder.chainId(…)` set it, and validation rejects a `chainId` without `chain` or one whose namespace disagrees with it (`eip155` with `evm`, `tezos` with `tezos`, none with `bitmark`; `tezos:mainnet` is not a chain id).
  - `ContractNetwork(contract)` returns the declared `chainId`, or `undefined` when there is none. `undefined` means **unspecified**: a contract that says `chain: "evm"` and no more does not say Ethereum mainnet, and nothing in this SDK assumes it does. A consumer may try `eip155:1` as a legacy heuristic, but must treat the result as unverified and must not record it as the item's network.
  - `TokenKey(contract)` returns `<chainId>:<address>:<tokenId>` (EVM address lowercased), the identity the spec requires, or `undefined` when any of the three is missing. Do not key a token on `address` and `tokenId` alone.
  - `CheckChainIDs(playlist)` lists the items that break the producer rule: a playlist declaring `dpVersion` 1.2.0 or later must carry `chainId` on every `evm` contract of `onChain` or `seriesRegistry` provenance. The JSON Schema does not enforce this (an item is also validated on its own, with no `dpVersion` in view), so producers run it alongside validation. It returns an empty list for earlier versions.
  - `ParseChainID('eip155:42161')` splits a CAIP-2 id into `{ namespace, reference, raw }` and throws on anything else.
- `PlaylistBuilder.build()` picks `dpVersion` from the items when `.dpVersion()` is not called: `1.2.0` when they satisfy the producer rule above, `1.1.0` when an `evm` contract has no `chainId`. An explicit `1.2.0` or later that the items do not back throws; an explicit earlier version always stands. The builder never fills in a network.
- **Profiles (draft, DP-1 core v1.2.0 `profile.md`, profileVersion 0.1.0; [display-protocol/dp1#68](https://github.com/display-protocol/dp1/pull/68) merged, identity change pending in the spec).** A Profile is a signed, updatable description of one named person (an individual, a group or an organization); an `Entity` points to one with `ref` (Ref Manifest refVersion 1.5.0). `id` is the identity and `key` only verifies a signature.
  - `EntityBuilder.ref(uri)` sets it. An entity that carries `ref` must carry `id`, a lowercase UUID: the core schema refuses `ref` without one, or with a non-UUID `id` (an opaque producer label), for artists, playlist curators and note authors alike. `EntityBuilder.id()` is the identity, `.key()` the optional verification key, `.slug()` a label for the person's profile page (`^[a-z0-9]+(-[a-z0-9]+)*$`, 1-100 chars; never an identity, never compared). The channels extension still takes `Entity` from the frozen v1.1.0 Ref Manifest, so `ValidateChannel` accepts a `ref` unchecked, as the spec says; `ChannelBuilder.build()` checks every curator or publisher that carries `ref` against the core Entity, so a channel built here never has `ref` without a UUID `id`.
  - `ProfileBuilder` builds the unsigned draft (`profileVersion` defaults to `ProfileVersion`, `updated` to now); its `entity` must have a UUID `id`, may have `key`, and must not have `role` or `ref`. `ValidateProfile(doc, { requireSignatures })` and `ValidateProfileSubject` check the schema; `ParseAndValidateProfile(raw)` validates a signed profile and throws `ErrorCode.ProfileInvalid` (`SchemaHooks.ProfileSchemaValidate`). `RefManifestBuilder` defaults `refVersion` to `1.5.0` when an artist, or an author on one of its links, carries `ref` or `slug`.
  - `SignProfile(profile, signer, role, ts)` signs per DP-1 §7.1.1 (JCS of the profile without `signatures`) and returns the signature to append; roles are `subject`, `publisher`, `institution`, `agent`, `feed`, and a `subject` signature needs `entity.key` and is refused from any other key. `entity.key` is the person's key whichever party signs: a profile a publisher signs on someone's behalf may carry it, and the publisher's signature is checked against the trusted publisher, not against `entity.key`. Signers are the existing `NewEd25519Signer` (`did:key`) and `NewEthereumSigner` (`did:pkh:eip155`); there is no Tezos algorithm, as the spec defines none.
  - `AcceptProfile(profile, { entryId, entryKey?, trustedPublishers?, now?, maxClockSkewMs? })` applies §4.2–§4.4 for one referring entry and never throws on a bad profile: it validates, keeps the signatures that verify (others are ignored), requires `entity.id` to equal the entry's `id` (lowercased UUID, `NormalizeID`), refuses `updated` more than five minutes ahead, then accepts with `trust: 'subject'` when a verified signer is the entry's `entryKey`, else `trust: 'publisher'` when one is in `trustedPublishers` — a trusted publisher counts even when the entry declares a key, and an entry without `entryKey` is not a failure, it accepts publishers only. Signing the referring document does not make a signer count; `role` grants nothing. A refusal names its `reason` (`entry-has-no-id`, `schema`, `no-verified-signature`, `subject-mismatch` = id mismatch, `no-counted-signer`, `updated-in-future`), and the consumer shows the inline Entity. **Legacy:** an entry with `entryKey` and no UUID `entryId` (`ref` + `key`, Ref Manifest 1.4.0) is judged by the old condition (`entity.key` equals `entryKey`); this branch, `acceptLegacyKeyedEntry`, is to be dropped one release after producers republish with an `id`. `VerifiedProfileSigners` lists the verifying `kid`s; `SameDID` compares keys as §4.3 does (a `did:pkh:eip155` address case-insensitively).
  - Not here: fetching `ref`, caching and version ordering against a cached profile, applying an accepted profile over the inline Entity (§4.5), merging entries (§4.6), `did:web` resolution.
- `DisplayForItem(def, ref, item)` merges display preferences in the spec's order, last write wins per field: `defaults → inlineManifest → ref → override.display → item.display`. Pass the fetched manifest as `ref`; the inline one is read from the item. `ManifestForItem(ref, item)` returns the manifest that describes an item (`ref`, else `inlineManifest`). `DurationForItem` reads the item's `duration`, then `override.duration`, then `defaults.duration`.
- `parseDisplayAt(displayAt, localTimezone?)` parses item release times with the timezone rules above; throws on malformed input.
- `parseDisplayAtNanoseconds(displayAt, localTimezone?)` returns the exact epoch nanoseconds used by the scheduler; use it when sub-millisecond release times matter.
- `computeActiveSet(playlist, now, localTimezone?)` activates `displayAt` scheduling whenever at least one item has that field; otherwise it returns all items. `now` accepts a `Date` (millisecond precision) or epoch-nanoseconds `bigint` for exact sub-millisecond scheduling. Unresolvable `displayAt` values are skipped.
- `nextDisplayAt(playlist, now, localTimezone?)` returns the soonest future resolvable `displayAt`. With `bigint` `now`, it returns epoch nanoseconds; with `Date` `now`, it returns a `Date` rounded up to avoid early timers.

## Runtimes: Node, browsers, Cloudflare Workers

Validation never compiles a schema at runtime. AJV normally builds each validator with `new Function(...)` on first use, which throws `Code generation from strings disallowed for this context` on workerd and other runtimes that disable dynamic codegen — and only there, so a green Node test run says nothing about it ([#24](https://github.com/display-protocol/dp1-js/issues/24)). The schemas are instead compiled to plain JavaScript ([AJV standalone](https://ajv.js.org/standalone.html)) when the package is built, so validation, every builder's `build()`, and every `ParseAndValidate*` work unchanged on Workers and under a browser's content security policy.

No part of the package needs Node. Signing, verification, canonicalization and the dynamic-query client are written against `Uint8Array`, Web Crypto's random source, `fetch` and `@noble/curves` / `@noble/hashes`, so the same published build runs in Node, in a web browser and on Cloudflare Workers — with or without `nodejs_compat`. A bundler resolves it for a browser with no polyfills, and a Worker needs no compatibility flag for it.

What differs by runtime, and only this:

- **Returned bytes.** `JcsTransform`, `Ed25519PublicKeyFromDIDKey` and a signer's `sign()` return a `Buffer` where the runtime has one (Node, and Workers under `nodejs_compat`), exactly as before, and a plain `Uint8Array` anywhere else. The bytes are the same. The exported `RuntimeBytes` type follows the consumer's own typings the same way. Inputs take a `Uint8Array` (so a `Buffer` too) or a string everywhere.
- **Key containers.** Every runtime reads an Ed25519 key as PKCS#8 / SPKI DER (bytes, or hex/base64 for a private key), as an unencrypted PEM (a string for a public key, `{ key: pem }` for a private one), as a `{ key, format: 'jwk' }` descriptor, or as a `KeyObject`. In a browser, `crypto.subtle.exportKey('pkcs8', key)` and `exportKey('spki', key)` give the DER. On Node, anything else `node:crypto` reads — an encrypted PEM with its `passphrase`, a `CryptoKey` — still works (Node 22.3 or later; on 22.0–22.2 pass a `KeyObject` for those).
- **The dynamic-query endpoint policy.** The scheme, user-info, fragment and literal-address checks run everywhere. Refusing a host _name_ that resolves to a non-public address needs a system resolver, which only Node-like runtimes have (a Worker with `nodejs_compat` is one); a browser, or a Worker without it, cannot learn the address `fetch` will connect to, so there the request goes ahead under the platform's own network rules.

Signatures and verdicts do not differ: Ed25519 signing is deterministic, and verification applies the same strict (cofactorless) check as OpenSSL and Go's `crypto/ed25519`, so a document gets the same answer from `dp1-js` on every runtime and from `dp1-go`.

AJV is a build-time dependency only; installing `dp1-js` pulls in `@noble/curves` and `@noble/hashes` and nothing else. CI runs the test suite three times — on Node, in Chromium (`npm run test:browser`) and in workerd (`npm run test:workers`) — and `npm run smoke:workerd` runs the built package inside `wrangler dev --local` on a Worker with no `nodejs_compat` flag, asserting an accepted and a rejected document and a sign/verify round trip. Test files named `*.node.test.ts` need Node itself and run there only; everything else must pass on all three.

## Schema provenance and parity

Embedded JSON Schema files under `src/schema/` are byte-identical copies of the specification repository, [`display-protocol/dp1`](https://github.com/display-protocol/dp1), at the commit named in `src/schema/dp1-commit.txt`. The core version the spec's `core/latest` names (currently **v1.2.0**) is embedded at `src/schema/core/`, and each earlier, frozen version under its own segment (`src/schema/core/v1.1.0/`); validation uses the current one for every 1.x document, since a minor version never invalidates a document that was valid before it. The earlier Ref Manifest is still compiled in, because the channels extension references `Entity` from the v1.1.0 `$id`. `scripts/check-schema-sync.sh <dp1-checkout>` fails when a schema has drifted from that commit, when an upstream schema is missing locally, or when a local file has no upstream counterpart; `--write` copies the pinned files in (the TypeScript types, builders, merge rules and tests the new schemas imply still need a hand-written port). A `Schema sync` CI job runs the check on every change under `src/schema/`. Payloads that passed validation under older, looser schemas may fail — for example invalid `license` values or provenance blocks without `type`.

**Parity with dp1-go.** `dp1-go` pins the same schemas to the same commit (`internal/schema/dp1-commit.txt`, [`check-schema-sync.sh`](https://github.com/display-protocol/dp1-go/blob/main/scripts/check-schema-sync.sh)), so a document this SDK accepts is accepted by the Go reference and vice versa, schema-for-schema. `src/schema/core/playlist-group.json` is the one exception to the provenance rule above: the spec removed the Playlist-Group object ([dp1#41](https://github.com/display-protocol/dp1/pull/41)), so that file has no upstream counterpart and is retained from dp1-go for backward compatibility — both SDKs list it as a named exception in their sync script.

### Playlist-Group is deprecated

The DP-1 spec removed the Playlist-Group (Exhibition) object in [dp1#41](https://github.com/display-protocol/dp1/pull/41) — channels superseded it before it saw production use, and per the spec, zero groups were ever published. Every Playlist-Group export here is now marked `@deprecated`: `parsePlaylistGroup`, `PlaylistGroupDocument`, `PlaylistGroupBuilder`, `ValidatePlaylistGroup`, `ParseAndValidatePlaylistGroup`, `VerifyPlaylistGroupSignatures`, `SchemaHooks.PlaylistGroupSchemaValidate`, `ErrorCode.PlaylistGroupInvalid`, and the `PlaylistGroup` type.

Nothing has changed at runtime — existing documents still parse, validate, and verify exactly as before. Use the channels extension (`ChannelBuilder`, `ValidateChannel`, `VerifyChannelSignatures`) for new work. Removal is deferred to a major release, ideally coordinated with `dp1-go`, which still ships the object; dropping it here alone would open a fresh parity gap.

Thumbnail dimensions are the one place the schema has since been _loosened_ ([display-protocol/dp1#44](https://github.com/display-protocol/dp1/pull/44)): `w` and `h` are optional on a `Thumbnail` (only `uri` is required), so a producer holding a bare thumbnail URL omits them rather than guessing. When present they are still validated as integers ≥ 1. Every document that validated before still validates, but consumers must treat `w` / `h` as possibly absent.

The item-level `displayAt` field follows the Playlist Extension v0.2.0 overlay (display-protocol/dp1 PR [#37](https://github.com/display-protocol/dp1/pull/37)); it is optional and ignored by older runtimes. `playlist.schedule` is not part of this extension.

Item-level `inlineManifest` follows the same overlay (display-protocol/dp1 PR [#38](https://github.com/display-protocol/dp1/pull/38)): a complete Ref Manifest carried on the item instead of behind a `ref` URL, for playlists with nowhere to host a manifest document. Same schema and validation as a ref-fetched manifest, and integrity comes from the playlist signature, so no `refHash` is needed. When an item has both, a consumer resolves `ref` first; this library stores what you give it and does not drop either.

Both validation paths enforce it: the per-item overlay lives in a single `$defs/PlaylistItemExtension` shared by `playlist_with_extension.json` and `playlist_item_with_extension.json`, so `ValidatePlaylistItemWithPlaylistsExtension` checks a nested manifest exactly as whole-playlist validation does. (The single-item schema used to omit `inlineManifest`; fixed upstream in [display-protocol/dp1#46](https://github.com/display-protocol/dp1/pull/46), reported from this SDK as [dp1#45](https://github.com/display-protocol/dp1/issues/45).)

See [CHANGELOG.md](./CHANGELOG.md) for breaking validation changes.

## Repo Layout

The repository keeps a familiar module structure in JS:

- `src/playlist`
- `src/playlistgroup`
- `src/refmanifest`
- `src/profile`
- `src/merge`
- `src/sign`
- `src/jcs`
- `src/extension/*`

## Development

```bash
npm install
npm run lint
npm run type-check
npm test
```

Validators are generated from `src/schema/*.json` into `src/validate/generated/` by `npm run generate:validators`, which `build`, `test`, and `type-check` run first (and `npm install` triggers through `prepare`). The generated files are build artifacts: they are gitignored, and a schema change is picked up by regenerating, never by editing them. The generator also derives the `-unsigned` schema variants that `{ requireSignatures: false }` validates against, so those stay in step with the signed ones.

`npm run smoke:workerd` builds the package, installs it into a throwaway Worker, and exercises it under `wrangler dev --local` (needs network access for the wrangler install).

`npm run check:packaging` builds the package and runs `publint --strict` and `attw --pack .` over what would be published, so a broken `exports` map fails here rather than in a consumer's `tsc` (as [#30](https://github.com/display-protocol/dp1-js/issues/30) did). It runs in CI as the `packaging` job, and again in `publish.yml` before the package reaches npm.

`bash scripts/check-schema-sync.sh <dp1-checkout>` checks `src/schema/` against the commit pinned in `src/schema/dp1-commit.txt`; `--write` copies the pinned upstream files in (the TypeScript port is still by hand). It runs in CI as the `Schema sync` workflow on every change under `src/schema/`.

The package declares `"sideEffects": false`, which lets a bundler drop what a consumer does not import — most of all the ~853 KB Ajv validator chunk, which a consumer that only parses documents never touches (bundling `parsePlaylist` alone goes from ~915 KB to ~1.3 KB). That claim holds only while nothing hand-written in `src/` runs at import time, so the built-in `ed25519` and `eip191` verifiers register on the first read of the registry rather than at module scope; `GetVerifier` and `SupportedAlgorithms` populate them before consulting it. A verifier passed to `RegisterVerifier` always wins, whether it is registered before or after that first read. Note that `*Builder.build()` schema-validates, so a builder import is not a parse-only import and keeps the chunk. `tests/package.test.ts` pins the field, the lazy registration, both precedence orderings, and the tree-shake itself — including a bundled, tree-shaken consumer that verifies a real signature.

One import-time side effect remains, in generated code: Ajv writes `validateNN.evaluated = {...}` metadata at the top level of `src/validate/generated/validators.js`. Only `unevaluatedProperties` / `unevaluatedItems` read it, no schema here uses either, and `scripts/generate-validators.mjs` fails the build if one starts to — at which point the `sideEffects` claim has to be narrowed rather than left to mis-validate quietly in a consumer's bundle.

## Requirements

- Node.js 22+
- npm for dependency installation

## Notes

- This rewrite is intentionally dependency-light.
