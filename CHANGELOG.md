# Changelog

All notable changes to this project are documented here.

## Unreleased

### Fixed

- A `dynamicQuery` `itemMap` that swaps or chains names puts every field where the map says. With
  `{"title":"source","source":"title"}` one of the two was lost, depending on the order of the map's
  keys. A source name the response item does not hold (`constructor`, say) no longer removes the
  target field.

## 2.13.0 — 2026-12-23

### Fixed: DP-1 conformance

Some inputs that were accepted are now refused. Check stored documents with this version before
relying on them.

- `Validate*`, `ParseAndValidate*` and builders refuse a non-finite number (`1e400`,
  `Infinity`, `NaN`), a `uuid` written as `urn:uuid:…`, a `date-time` with a space for `T` or a
  `+0000` / `+00` offset, and a `uri` with a malformed authority (`https://x:abc/`). `a:` is now
  accepted as a `uri`.
- Signing, verification and `JcsTransform` refuse a repeated member name; signing and
  verification refuse a document that is not a JSON object. Documents read from bytes must be
  UTF-8.
- Verification refuses a `sig` that is not unpadded base64url (padding, the standard alphabet,
  stray characters, a newline) and a legacy `ed25519:0x…` signature. Canonicalization, hashing,
  signing and verification refuse a lone surrogate and a non-finite number, both of which could
  change a signed document's content without changing its hash.
- `AcceptProfile` no longer takes the legacy `key` path for an entry whose `id` is not a UUID.
  `updated` may be a leap second.
- `DisplayForItem` applies `item.inlineManifest`; `DurationForItem` applies `override.duration`.
  New: `ManifestForItem`.
- dynamicQuery: a template that cannot be replaced (`{{constructor}}`, `{{ limit }}`) skips the
  query; every redirect target is held to the endpoint policy (at most 5); CGNAT, benchmarking,
  multicast, reserved and NAT64-mapped private addresses are refused; any non-empty `errors`
  fails a GraphQL response.
- Validation and the builders refuse a `provenance.contract.seriesId` too large for a number; send
  it as a decimal string. A dynamicQuery item carrying one is discarded.
- `ParseDPVersion` accepts SemVer only. An empty `chainId` names no network: `CheckChainIDs` reports
  it, and `ContractNetwork` and `TokenKey` return `undefined`.

### Added

- **Runs in web browsers and on Cloudflare Workers, as well as Node, from the same build.** The
  package no longer imports `node:crypto`, `node:dns`, `node:net` or `node:buffer`, and no
  longer uses the `Buffer` global: it bundles for a browser with no polyfills, and a Worker needs
  no `nodejs_compat` flag for it. Parsing, validation, canonicalization, signing and verification
  (Ed25519 and EIP-191) and the dynamic-query client all work there.
- `VerifyLegacySignatureJSON(raw, trustedKeys)`: verifies a document's legacy `signature`
  (§7.1.2) against the keys you trust and returns the one that signed, with
  `ErrNoLegacySignature` and `ErrNoTrustedKeys` told apart from `ErrSigInvalid`.
- `SignMultiAsync` and `SignProfileAsync` await a signer that returns a Promise, and
  `NewEthereumWalletSigner` adapts a wallet's `personal_sign` (EIP-191). The type
  `AsyncSigner` is exported. `SignMulti` and `SignProfile` are unchanged.
- Exported from the package root: `ValidatePlaylistByFields` (picks the playlist schema a
  document's fields require), the types `DP1Playlist`, `DP1PlaylistItem`, `Signature`,
  `SignatureAlg`, `SignatureRole`, `DPVersionString`, the dynamic-query errors
  (`ErrDynamicQuery*`) and profile names (`ProfileHTTPSJSONV1`, `ProfileGraphQLV1`).
- `computeActiveSet` and `nextDisplayAt` accept the playlist a `PlaylistBuilder` returns; before,
  TypeScript rejected it.
- Exported types `RuntimeBytes`, `Ed25519PrivateKeyInput`, `Ed25519PublicKeyInput`,
  `KeyObjectLike`, `KeyDescriptorLike`. The declarations no longer need `@types/node`.
- CI runs the test suite in Chromium and in workerd as well as on Node, and the workerd smoke test
  runs on a Worker without `nodejs_compat`.

### Changed

- Running in more places changes nothing for existing Node callers: the signed bytes, every
  verification verdict, the accepted key containers and the `Buffer` return values are the same. Ed25519 verification applies the
  same strict check as OpenSSL, which it used before, and as dp1-go.
- Raw-document parameters are typed `Uint8Array | string` (a `Buffer` is a `Uint8Array`). A plain
  `Uint8Array` is now read as JSON text, where before only a `Buffer` was.
- Off Node, the byte-returning functions (`JcsTransform`, `Ed25519PublicKeyFromDIDKey`, a
  signer's `sign()`) return `Uint8Array`, and the dynamic-query endpoint policy cannot check which
  address a host name resolves to (there is no resolver); its other checks still apply.

## 2.12.0 — 2026-12-22

Follows display-protocol/dp1 `b0ea9c1` ([dp1#66](https://github.com/display-protocol/dp1/pull/66)).

### Added

- `Entity.alias`, the name a person or organization goes by (`name` is the full name):
  `EntityBuilder.alias()` and the type. `RefManifestBuilder` defaults `refVersion` to `1.5.0` when
  an artist carries it.
- Playlist item `renditions[]` (Playlists extension §3.9), other encodings of the same work:
  `Rendition` type, `PlaylistItemBuilder.renditions()` / `.addRendition()`.

### Changed

- **Stricter validation**, as the spec now says: an `alias` that is not a non-empty string
  (artists, curators, publishers, note authors) and a `renditions` member of any other shape than a
  non-empty array of `{ uri, mediaType }` are refused. Both were previously unchecked. A playlist
  or item with `renditions` is validated with the playlists extension.

- Docs: `entity.key` on a Profile is the person's key whichever party signs it
  ([display-protocol/dp1#74](https://github.com/display-protocol/dp1/pull/74)). No behaviour change.

## 2.11.0 — 2026-12-15

Implements the **identity change** to Profiles and `Entity.ref` (spec branch
`entity-id-identity` in display-protocol/dp1, Ref Manifest refVersion 1.5.0, profileVersion
0.1.0, changed in place while it is a draft): `id` is the identity of a named person, `key` only verifies a signature.

### Changed (breaking for `AcceptProfile` callers and for `ref` without `id`)

- `AcceptProfile(profile, { entryId, entryKey?, … })`: `entity.id` must equal the entry's `id`
  (lowercased UUID, `NormalizeID`); a verified signer counts when it is `entryKey` (when given) or
  a trusted publisher. An entry without a key is no longer a failure. Reasons: `entry-has-no-id`
  replaces `entry-has-no-key`; `subject-mismatch` now means id mismatch.
- Legacy: an entry with `entryKey` and no `entryId` is still judged by the 1.4.0 rule
  (`entity.key` equals it), in one named branch to be dropped later.
- `Entity.ref` requires a UUID `id` instead of `key`; `ProfileBuilder` / `ValidateProfileSubject`
  require `entity.id` (UUID) and make `key` optional; `ProfileVersion` stays `0.1.0` (the spec changes the draft in place);
  `RefManifestBuilder` defaults `refVersion` to `1.5.0` when an entity carries `ref` or `slug`.

### Added

- `Entity.slug`, `EntityBuilder.slug()`, `NormalizeID`.

### Schemas

- `ref-manifest.json` and `profile.json` are copied from display-protocol/dp1#72 (merge commit `07795cb`);
  `dp1-commit.txt` is pinned to that merge commit.

## 2.10.0 — 2026-12-12

Implements the draft **Profile** document and `Entity.ref` from
[display-protocol/dp1#68](https://github.com/display-protocol/dp1/pull/68) (core v1.2.0
`profile.md`, profileVersion 0.1.0; Ref Manifest refVersion 1.4.0).

### Added

- `Entity.ref` and `EntityBuilder.ref()`. The core schema refuses `ref` without `key` or not a
  string (playlist artists, curators and note authors); `ChannelBuilder.build()` applies the same
  rule to channel curators and the publisher, which `ValidateChannel` leaves unchecked because the
  channels extension uses the v1.1.0 Entity.
- `Profile`, `ProfileSubject`, `ProfileSignature`, `ProfileSignatureRole` types; `ProfileBuilder`
  and `ProfileVersion`; `ValidateProfile` and `ValidateProfileSubject` (embedded
  `schemas/profile.json`).
- `SignProfile`, `VerifiedProfileSigners`, `AcceptProfile` (profile.md §4.2–§4.4: subject vs
  trusted-publisher trust, `entity.key` against the entry's `key`, future `updated` refused) and
  `SameDID`. `RoleSubject`; `SignMulti*` take `kind: 'profile'`.
- `ParseAndValidateProfile`, `SchemaHooks.ProfileSchemaValidate`, `ErrorCode.ProfileInvalid`.
- `RefManifestBuilder` defaults `refVersion` to `1.4.0` when an artist, or an author credited on
  one of its links, carries `ref`.

### Changed

- A `ref` member on an Entity that is not a string, or appears without `key`, previously
  unchecked, is now invalid (Ref Manifest 1.4.0).

### Schemas

- `src/schema/dp1-commit.txt` is pinned to `53284db246f7ed9e469f60f8c6252c78ef75a95a`, the merge
  of dp1#68.

## 2.9.0 — 2026-12-09

Implements **DP-1 core v1.2.0**: `provenance.contract.chainId`
([display-protocol/dp1#69](https://github.com/display-protocol/dp1/issues/69), spec PR
[#70](https://github.com/display-protocol/dp1/pull/70)). `contract.chain` was always a chain
_family_ (`evm`, `tezos`, …) and never named a network, so a contract on Base or Arbitrum One
could not be expressed and consumers read `evm` as Ethereum mainnet. Minor rather than patch: new
optional fields, builder methods and helpers, additive to every existing document. One default
changes — see `PlaylistBuilder` below.

### Added (core v1.2.0: chainId, dp1#70)

- `Contract.chainId` and `Dependency.chainId`, a CAIP-2 chain id (`eip155:1`, `eip155:42161`,
  `tezos:NetXdQprcVkpaWU`); new `ChainIDString` type. `ContractBuilder.chainId()` and
  `DependencyBuilder.chainId()`.
- Validation checks `chainId` for CAIP-2 shape, requires `chain` beside it, and requires the
  namespace to agree with the family: `eip155:<decimal>` with `evm`, `tezos:Net…` with `tezos`
  (so the alias `tezos:mainnet` is rejected), any other namespace with `other`. A legacy `evm`
  contract with no `chainId` stays valid.
- `ContractNetwork(contract)`: the declared `chainId`, or `undefined` for an unspecified network.
  It never answers `eip155:1` for a bare `evm` contract.
- `TokenKey(contract)`: `<chainId>:<address>:<tokenId>`, the identity the spec requires, or
  `undefined` when any part is missing.
- `CheckChainIDs(playlist)`: findings for the v1.2.0 producer rule — a playlist declaring
  `dpVersion` ≥ 1.2.0 must carry `chainId` on every `evm` contract of `onChain` or `seriesRegistry`
  provenance. The schema does not enforce this rule, so producers call it.
- `ParseChainID(s)`: splits a CAIP-2 chain id, throws on anything else.
- Types `ChainID`, `ChainIDFinding`, `ContractLike`.

### Changed

- `PlaylistBuilder.build()` no longer always defaults `dpVersion` to `1.1.0`. With no
  `.dpVersion()` call it writes `1.2.0` when the items satisfy the producer rule and `1.1.0` when
  an `evm` contract has no `chainId`; an explicit `1.2.0` or later that the items do not back
  throws. Callers that want the old output pass `.dpVersion('1.1.0')`, which always stands.
  **Do not publish `chainId` to a feed before it runs a dp1-go that declares the field**:
  dp1-feed-v2 decodes strictly and rejects an unknown `chainId` with a 400.
- Signing and verification are unchanged, and already covered `chainId`: they work on the
  caller's bytes, so the field is part of the signed payload. A regression test pins the exact
  canonical payload and digest.

### Schemas

- `src/schema/dp1-commit.txt` is pinned to `ed100332a288c066d997a9cfddff641915510595`, the dp1
  [v1.2.0](https://github.com/display-protocol/dp1/releases/tag/v1.2.0) release.
- The spec now keeps two core versions (`core/v1.1.0/`, frozen, and `core/v1.2.0/`).
  `scripts/check-schema-sync.sh` embeds the version `core/latest` names at `src/schema/core/` as
  before, and each earlier version under `src/schema/core/<version>/`; it used to map every
  version onto `src/schema/core/`, where the two would overwrite each other, and now fails on any
  such collision. The playlists and content-rating composed schemas reference core v1.2.0; the
  channels extension still references the v1.1.0 Ref Manifest, which stays compiled in.

## 2.8.0 — 2026-11-26

- `parsePlaylist`, `parseDP1Playlist` and `ParseAndValidatePlaylist` validate against the schema
  the playlist's fields require (core, playlists extension, content-rating, or both), as
  `PlaylistBuilder.build()` does. A playlist with `items: []` and `dynamicQuery` is accepted again;
  a playlist whose extension fields violate their schema is now rejected.
- `dynamicQuery`: an invalid response item is discarded and reported (`opts.onInvalidItem`, else
  `console.warn`) instead of failing the whole batch.
- `DisplayForItem`: a ref manifest's `interaction.mouse` merges flag by flag instead of replacing
  the whole object.
- `DisplayForItem`: an explicit `keyboard: []` in a ref manifest, override or item replaces the
  inherited list instead of being ignored.

## 2.5.1 — 2026-11-09

Adds the Playlist Extension's `satellites[]` field from the draft DP-1 amendment
([display-protocol/dp1#62](https://github.com/display-protocol/dp1/issues/62),
[#63](https://github.com/display-protocol/dp1/pull/63)): smaller playlists — a burn
record, a memento run, a catalog or launch-party edition — named on a parent playlist and
rendered as a labeled section of its page. Minor rather than patch: it's a new optional
field and builder surface, additive to every existing document and call site.

### Added (playlist: satellites, draft dp1#63)

- `Playlist.satellites[]` ([display-protocol/dp1#62](https://github.com/display-protocol/dp1/issues/62),
  draft [#63](https://github.com/display-protocol/dp1/pull/63) §3.8): smaller playlists
  published around this one — a burn record, a memento run, a catalog or launch-party
  edition — named here on the parent and rendered as a labeled section of its page, rather
  than as a show of its own. Each satellite stays a complete, independent playlist and a
  member of `channel.playlists[]` in its own right; `satellites[]` only changes how a
  browsing consumer presents it. New `Satellite` type (`playlist` URI and `kind`, both
  required; optional `title`, `note`); `PlaylistBuilder.satellites()` / `.addSatellite()`,
  matching `.links()` / `.addLink()`. `ValidateSatellite` joins the `Validate*` helpers.
- `src/schema/dp1-commit.txt` is temporarily pinned to
  `9a172f0604db3f895c94be537625c59a75c52871` on the still-open dp1#63 draft branch (not a
  commit on `display-protocol/dp1`'s default branch) so the embedded schema can carry
  `satellites[]` ahead of merge. Re-pin to a commit on `main` once dp1#63 merges and tags.

## 2.5.0 — 2026-11-02

Catches the SDK up with the DP-1 spec's Entity consolidation and the draft content-rating
extension ([display-protocol/dp1#52](https://github.com/display-protocol/dp1/pull/52),
[#55](https://github.com/display-protocol/dp1/pull/55)), matching `dp1-go` v0.7.0–v0.7.2
field-for-field. A minor bump, not a patch: `Entity.key` goes from required to optional, and
`Contract.seriesId` widens from `number` to `number | string`.

### Added (schema pin and sync check)

- `src/schema/dp1-commit.txt` names the `display-protocol/dp1` commit this SDK implements;
  `scripts/check-schema-sync.sh <dp1-checkout>` fails when an embedded schema differs from
  dp1 at that commit, when an upstream schema is missing locally, or when a local file has no
  upstream counterpart (`playlist-group.json` is the one named exception — the spec removed
  it in [dp1#41](https://github.com/display-protocol/dp1/pull/41), but this SDK keeps a
  deprecated surface for it). `--write` copies the pinned files in; the TypeScript port stays
  by hand. A `Schema sync` GitHub workflow runs the check on every change under
  `src/schema/`, mirroring `dp1-go`'s own `check-schema-sync.sh`. `src/schema/` was resynced
  to the pin, closing four spec PRs' worth of drift that nothing here had caught.
- Pinned schema JSON is excluded from Prettier: reformatting a byte copy would make every
  sync a diff against upstream's own formatting instead of its content.

### Added (Entity consolidation — one model for everyone a DP-1 document names)

- `Entity` is now the one model for an artist, a curator, a channel publisher, or a note's
  author (dp1#55, registry 1.0.9). It gains `role`
  (`'artist' | 'curator' | 'partner' | 'sponsor' | 'publisher' | 'other'`) and `location`,
  alongside the `addresses` / `avatar` / `biographies` / `links` fields `Artist` already had.
  `key` is **no longer required** — a wallet-based publisher can now be named with no DID.
  `EntityBuilder` grows `.role()` and `.location()` to match.
- `Artist` is now a type alias of `Entity`, and `ArtistBuilder` an alias of `EntityBuilder` —
  same schema, byte-identical output — replacing a second hand-maintained copy that the
  schema's own `$ref` consolidation made redundant.
- `Link.type` gains `'profile' | 'publication' | 'article' | 'event' | 'news'`; `Link` gains
  `title`, `date`, `thumbnail`, and `authors` (`Entity[]`), so a consumer can render a link as
  a card — a headline, a date, a cover image, a byline — without fetching the page.
- `src/validate/index.ts`'s `entity` leaf validator now points at the core Ref Manifest's
  shared `Entity` definition instead of the old channels-only copy.

### Added (refVersion 1.2.0: medium, permissions, imageRendering, decimal seriesId)

- `Metadata.medium` (+ new `MediumBuilder`): what the work is made of, twice over — a
  closed-enumeration `type` a catalog filters on, and `details[]` display lines shown under
  the title.
- `Controls.permissions` (+ `ControlsBuilder.permissions()` / `.addPermission()`): device
  capabilities the work needs to run as intended (`'camera'`, `'microphone'`).
- `DisplayPrefs.imageRendering` / `DisplayControls.imageRendering`
  (`'auto' | 'pixelated'`, + builder methods on both), resolved by `merge.DisplayForItem` in
  the same precedence slot as every other display field.
- `Contract.seriesId` widens from `number` to `number | string`: a decimal string
  (`^[0-9]+$`) for a series id too large for a JSON number to hold exactly — for example a
  256-bit id, the same reason `tokenId` is a string. `ContractBuilder.seriesId()` accepts
  either.
- `RefManifestBuilder`'s `refVersion` default now reaches `'1.2.0'` when any of the above is
  set, or when an artist entity/link carries any refVersion-1.2.0 Entity-consolidation
  addition (`key` / `role` / `location`, or a `links` entry using a new `type` or carrying
  `title` / `date` / `thumbnail` / `authors`) — the same pattern as the existing 1.1.0 lift
  for artist-profile fields. An explicit `.refVersion()` still wins.

### Added (playlist: openAt, links, visibility, Note title/author)

- `Playlist.openAt` (dp1#55): when the playlist's own subject became public — an exhibition's
  opening, a collection's release. Reuses `displayAt`'s wire shape for one consistent date
  format, but is unrelated to §3.5 `displayAt` Scheduling and sets no eligibility, timer, or
  activation; distinct from `created` too, which churns on every re-export.
  `PlaylistBuilder.openAt()`.
- `Playlist.links[]` (dp1#55): editorial content about the playlist — articles, events,
  news — in display order, each a `Link` carrying a title, date, thumbnail and authors.
  `PlaylistBuilder.links()` / `.addLink()`.
- `Playlist.visibility` (dp1#55 §3.7, registry 1.0.8): `'public'` (the default when absent)
  or `'unlisted'` — a listing request, not access control. `PlaylistBuilder.visibility()`.
- `Note.title` and `Note.author` (an `Entity`; absent means the note is the curators' own).
  `NoteBuilder.title()` / `.author()`.

### Added (draft content-rating extension, registry 1.0.7)

- `PlaylistItem.contentRating` / `.contentReasons`: an open-vocabulary curatorial audience
  label (`v0.1.0` defines `'general'` and `'mature'`) and supporting reasons. Absence, or a
  value this SDK does not recognize, means unrated — nothing is assumed from an unfamiliar
  label, and only `'mature'` hides anything. New `src/extension/content-rating/` module
  exports `ContentRatingGeneral`, `ContentRatingMature`, and `isKnownContentRating` to branch
  on the values this SDK defines, matching `dp1-go`'s `Rating.Known()`.
- `PlaylistItemBuilder.contentRating()` / `.contentReasons()` / `.addContentReason()`, and
  `PlaylistBuilder` / `PlaylistItemBuilder` now route to the narrowest composed schema their
  fields require: core, playlists-extension, content-rating, or both extensions together.
- `PlaylistItemsFromDynamicQuery` now validates dynamic items against the combined
  playlists+content-rating schema instead of playlists alone, so a malformed rating on a
  dynamic item is rejected rather than passed through as unrated — parity with the `dp1-go`
  v0.6.2 fix.
- New validators: `ValidateContentRatingExtensionFragment`,
  `ValidatePlaylistItemWithContentRatingExtension`,
  `ValidatePlaylistWithContentRatingExtension`,
  `ValidatePlaylistWithPlaylistsAndContentRatingExtensions`, and their per-item /
  combined-extension counterparts.

### Changed (breaking at compile time: `Entity.key` optional, `Contract.seriesId` widened)

- `Entity.key?: string` (was `key: string`): a document or a builder call that omitted `key`
  and relied on the compiler to catch that now compiles; one that read `entity.key` as always
  a `string` must now handle `undefined`. No existing valid document stops validating — the
  schema itself dropped the requirement (dp1#55).
- `Contract.seriesId?: number | string` (was `number`): a consumer that assigned
  `contract.seriesId` to a variable typed `number` no longer compiles without a narrowing
  check. Every `seriesId` this SDK has ever emitted is still a valid `number`, so no existing
  value's _meaning_ changes — only the type a reader must now account for.

### Fixed

- `RefManifestBuilder`'s refVersion-1.2.0 detection covered only `medium` / `permissions` /
  `imageRendering` and missed the Entity-consolidation additions that landed in the same spec
  change: an artist entity carrying `key` / `role` / `location`, or a `links` entry using a
  new `type` (`profile` / `publication` / `article` / `event` / `news`) or carrying `title` /
  `date` / `thumbnail` / `authors`, was still defaulted to `refVersion: '1.1.0'`. Found by
  `feralfile-bot`'s review of [#38](https://github.com/display-protocol/dp1-js/pull/38).

### Parity with dp1-go

- Both SDKs now pin the same `display-protocol/dp1` commit via the same
  `check-schema-sync.sh` contract, so a document either SDK accepts or rejects — including
  every field and extension added in this release — is accepted or rejected the same way by
  the other, schema-for-schema. The README's former "parity is partial" list of known
  divergences no longer applies.

## 2.4.1 — 2026-09-14

### Added (artist profile on the Ref Manifest — refVersion 1.1.0)

- `src/schema/core/ref-manifest.json` is synced to upstream `display-protocol/dp1` after [#51](https://github.com/display-protocol/dp1/pull/51): `metadata.artists[]` entries gain `addresses` (raw wallet addresses, each non-empty), `avatar` (a `Thumbnail`), `biographies` (`{ text, source?, sourceUrl? }`, plain text) and `links` (`{ type: 'website' | 'twitter' | 'instagram' | 'other', url }`, full URLs only). `name` stays the only required field; every 1.0.0 manifest still validates.
- `Artist` gains the four fields; new `Biography`, `Link` and `LinkType` types are exported. `ArtistBuilder` gains `.addresses()` / `.addAddress()`, `.avatar(Thumbnail | ThumbnailBuilder)`, `.biographies()` / `.addBiography()` and `.links()` / `.addLink()`. `ValidateBiography` and `ValidateLink` join the `Validate*` helpers.
- `RefManifestBuilder.build()` defaults `refVersion` to `1.1.0` when any artist carries one of the four profile fields, since those fields exist only from that version; a manifest without them keeps the `0.1.0` default, and an explicit `.refVersion()` still wins.
- Identity contract, as the spec puts it (§4.1): `addresses` is the only field a consumer may use to recognize one artist across producers; `id` is producer-scoped. It is a signed claim of the producer, not a fact — a wallet can be shared — so two artist records whose address lists intersect are not thereby one artist. Contract addresses (Tezos `KT1…`, EVM collection contracts) name a collection and must not be listed.

### Deprecated

- `Artist.url` and `ArtistBuilder.url()`: superseded by a `links` entry of type `'website'`. Still accepted on the wire and by the builder. Per the spec (§4.1) — the SDK checks neither — a producer that emits both keeps them equal, and consumers read `links` first, falling back to `url` only when `links` is absent or empty.

## 2.4.0 — 2026-09-09

### Changed (verifier registration is lazy, and the package declares `"sideEffects": false`)

- The built-in `ed25519` and `eip191` verifiers now register on the first read of the registry instead of at module scope. `GetVerifier` and `SupportedAlgorithms` — the only two functions that read it, and the ones every `Verify*` path goes through — populate the defaults before consulting the map, once, so no import order can observe it empty.
- **Behaviour change, for consumers that registered their own verifier.** Precedence is unchanged in both orderings, but it is now a rule rather than a consequence of import order, so it is worth stating: a verifier registered with `RegisterVerifier` always wins. Registering _after_ first use overwrites the default, exactly as before. Registering _before_ first use now also wins, because a default never replaces an algorithm already in the map — where previously the module-scope call had necessarily already run, so "before first use" was not a case that existed. Nothing observable changes for a consumer that registers a new algorithm, or that registers nothing.
- With no import-time work left in hand-written `src/` (checked by walking the top-level statements of every non-generated module: the two `RegisterVerifier` calls were the only ones), `package.json` declares `"sideEffects": false` — the field `publint` had been suggesting on every `check:packaging` run and 2.3.2 deliberately withheld. The library is unchanged at runtime; the field only tells a bundler it may drop an unused module.
- One import-time side effect does remain, in generated code, and it is why that check says "hand-written": Ajv writes `validateNN.evaluated = {...}` metadata at the top level of `src/validate/generated/validators.js`. Only `unevaluatedProperties` / `unevaluatedItems` read it, no schema here uses either keyword, and dropping the metadata is therefore inert today — but it would fail quietly rather than throw, so `scripts/generate-validators.mjs` now fails the build if a schema starts using one. The `sideEffects` claim then has to be narrowed deliberately instead of going stale.
- Measured effect, bundling a consumer that imports only `parsePlaylist` with `esbuild --bundle --format=esm --platform=node --tree-shaking=true` against the built package: **~915 KB before, ~1.3 KB after** (936,645 → 1,308 bytes on the build this was measured on; content hashes move the exact figure a few bytes). The ~853 KB Ajv standalone validator chunk and the rest of the unused surface now shake out. A consumer that imports `ValidatePlaylist` still gets the validators (~835 KB, and slightly smaller than before because the non-validator surface it does not use now drops too). Note that every `*Builder` schema-validates in `build()`, so a builder import is not a parse-only import and keeps the chunk.
- `tests/package.test.ts` replaces the pin on the field's absence with four guards: the field is `false` and `src/sign/index.ts` has no module-scope `RegisterVerifier` call; the built package resolves `GetVerifier('ed25519')` and `GetVerifier('eip191')` in a consumer that registers nothing, and honours a consumer's verifier registered either side of first use; the tree-shake is proved by bundling a parse-only and a validating consumer with esbuild and asserting only the second contains a literal the generated validators emit ~86 times; and — the failure 2.3.2 withheld the field over, run rather than reasoned about — a signature-verifying consumer is bundled with tree-shaking on and then executed, signing and verifying a real ed25519 signature with nothing registered by hand. `esbuild` is now a direct devDependency (it was already installed as a `tsup` dependency at the same version) so the test does not rest on a transitive resolution.

### Changed (packaging is linted in CI)

- `npm run check:packaging` builds the package and runs [`publint --strict`](https://publint.dev) and [`attw --pack .`](https://arethetypeswrong.github.io) over it, and a `packaging` job in `.github/workflows/lint.yml` runs it on pull requests and on `main`. The `exports` bug fixed in 2.3.2 ([#30](https://github.com/display-protocol/dp1-js/issues/30)) passed lint, typecheck, tests, and the workerd smoke in this repo and only surfaced in a consumer's `tsc`; both tools flag it directly. Confirmed by reverting `exports` to the pre-2.3.2 shape on this branch: `attw` exits 1 with `Import resolved to an ESM type declaration file, but a CommonJS JavaScript file`, and `publint --strict` exits 1 on the same map. `publish.yml` runs it too, after `lint` and `test`, so nothing reaches npm without the check — #30 shipped because no packaging check existed anywhere. The job needs no `workerd`, so it costs one `npm ci` plus about five seconds: both tools shell out to `npm pack`, and each pack fires `prepare` -> `build`.
- `--strict` promotes publint warnings to errors, which is the level the #30 shape reports at. Suggestions stay advisory, so the job fails on a real packaging defect rather than on style preferences. `attw` needs no `--ignore-rules`: the built package is clean across `node10`, `node16` from both CJS and ESM, and `bundler`.
- `repository.url` is now the full git URL (`git+https://github.com/display-protocol/dp1-js.git`) that npm and publint expect. This is the only change visible in the published package.
- `publint`'s remaining suggestion was `sideEffects`, withheld at the time because `src/sign/index.ts` called `RegisterVerifier` twice at module scope to populate the registry `VerifyPlaylistSignatures` reads back by algorithm name — exactly the pattern `"sideEffects": false` lets a bundler drop while keeping the exports that depend on it, failing silently until the consumer's first signature check. Making that registration lazy removed the reason to withhold it; see the section above. Both changes are in this same unreleased range, so the field ships declared.

## 2.3.2 — 2026-09-08

### Fixed (CommonJS TypeScript consumers get CommonJS declarations)

- `exports` now carries a `types` inside each condition instead of one above them ([#30](https://github.com/display-protocol/dp1-js/issues/30)). A single top-level `types` handed `dist/index.d.ts` to every consumer, including one resolving under `require`; with `"type": "module"` TypeScript reads that file as an ESM declaration and refuses it from a CommonJS importer — `error TS1479` under `moduleResolution: node16`. The `require` condition now points at `dist/index.d.cts`, which the build has been emitting all along. `publint` and `arethetypeswrong` flagged the old shape and are clean on the new one.
- Runtime resolution is unchanged: `require('dp1-js')` still lands on `dist/index.cjs` and `import` still lands on `dist/index.js`. Only type resolution moves. The legacy top-level `main` / `module` / `types` fields are untouched, so a resolver that ignores `exports` sees exactly what it saw before.
- `tests/package.test.ts` pins the new map and asserts that every file it names exists after a build, so a packaging change that drops the `.d.cts` output fails there rather than in a consumer's `tsc`.

## 2.3.1 — 2026-08-13

### Fixed (validation runs on runtimes that forbid dynamic code generation)

- Validation no longer compiles schemas at runtime, so the whole validating surface works on Cloudflare Workers / workerd ([#24](https://github.com/display-protocol/dp1-js/issues/24)). AJV compiled each schema to source and evaluated it with `new Function(...)` on first use; workerd disables that in its isolates, so the first validation threw `Code generation from strings disallowed for this context`. Compilation was lazy, so a Worker booted fine and then failed on every request that built or validated a document — which is every builder `build()` and every `ParseAndValidate*`. The schemas are now precompiled into plain JavaScript validators ([AJV standalone](https://ajv.js.org/standalone.html)) by `scripts/generate-validators.mjs` when the package is built.
- No API change: same exports, same signatures, same thrown error carrying `cause: ErrValidation` and the `details` array of `{ path, message }` (with `instancePath || '/'` unchanged). `src/schema/*.json` stays the single source of truth; the generated validators are gitignored build artifacts, regenerated by `npm run generate:validators`, which `build`, `test`, and `type-check` run first. The generator also derives the `-unsigned` schema variants that `{ requireSignatures: false }` uses — previously built at runtime by cloning a schema and deleting its signature `anyOf` — from the same schemas, so they cannot drift from the signed ones.
- AJV and `ajv-formats` moved to `devDependencies` and are bundled into `dist`, so `dp1-js` now installs with `@noble/curves` and `@noble/hashes` as its only runtime dependencies. Format semantics are unchanged (`ajv-formats` full mode, as before). The published bundle grows accordingly, since it now carries the validators AJV used to build in memory.
- The library stays Node-targeted: the package root reaches `crypto` / `net` / `dns` and uses `Buffer`, so a Worker needs both `compatibility_flags = ["nodejs_compat"]` and `compatibility_date >= "2024-09-23"` (as it always has — the flag alone does not supply them), and a plain browser is still not a supported target. This change removes the codegen barrier, not the Node one.
- Two regression guards, because a normal Node test run cannot catch this class of bug (`new Function` is legal in Node): `tests/package.test.ts` exercises the built package in a child process started with `--disallow-code-generation-from-strings`, and `npm run smoke:workerd` runs a real Worker under `wrangler dev --local` — asserting both an accepted playlist and a rejection that still carries a usable `details` path — as its own CI job.

### Deprecated (Playlist-Group)

- Every Playlist-Group export is now marked `@deprecated`: `parsePlaylistGroup`, `PlaylistGroupDocument`, `PlaylistGroupBuilder`, `ValidatePlaylistGroup`, `ParseAndValidatePlaylistGroup`, `VerifyPlaylistGroupSignatures`, `SchemaHooks.PlaylistGroupSchemaValidate`, `ErrorCode.PlaylistGroupInvalid`, and the `PlaylistGroup` type. The DP-1 spec removed the Playlist-Group (Exhibition) object in [display-protocol/dp1#41](https://github.com/display-protocol/dp1/pull/41): channels superseded it before it saw production use and, per the spec, zero groups were ever published. dp1-js was still offering tooling to build, validate, and sign a document type the protocol no longer defines, with nothing in the API saying so.
- Nothing changed at runtime. Existing documents parse, validate, and verify exactly as before, the schema stays registered, and `tests/playlistgroup/group.test.ts` pins the whole surface so the deprecation cannot drift into a silent removal. The annotations resolve through the published type declarations, so `tsc` and editors report the deprecation at the call site.
- Removal is deferred to a major release rather than done now, and ideally coordinated with `dp1-go`, which still ships the object (`internal/schema/core/v1.1.0/playlist-group.json`). Dropping it here alone would open a third dp1-go parity gap on top of the two already documented in the README.

## 2.3.0 — 2026-08-13

### Changed (loosening: `Thumbnail.w` / `Thumbnail.h` optional)

- `Thumbnail` now requires only `uri`; `w` and `h` are optional, matching the relaxed core ref-manifest schema ([display-protocol/dp1#44](https://github.com/display-protocol/dp1/pull/44)). A producer holding a bare thumbnail URL omits the dimensions rather than guessing them. When present they are still validated as integers ≥ 1, and `sha256` is unchanged. This is a loosening only — every document that validated before still validates — but it moves in the opposite direction from the 2.1.0 tightening, so a consumer that has been reading `thumbnail.w` unguarded since then must now treat both dimensions as possibly absent. The `Thumbnail` TypeScript type reflects this (`w?: number`, `h?: number`), so `tsc` will point at the unguarded reads.
- `ThumbnailBuilder.build()` omits `w` / `h` when they were never set, instead of emitting them as keys holding `undefined`. Callers that set both are unaffected, key order included. Callers that set neither — or only one — used to get a throw, since AJV's `required` rejects a key holding `undefined`; those calls now succeed and emit `{ uri }` or `{ uri, w }`. So no already-valid output changes shape, and no signed payload is affected. Key order is normalized by `build()` rather than inherited from setter order, which matters because the output feeds JCS canonicalization.

### Added (playlists extension: `inlineManifest` on playlist items)

- Playlist items accept optional `inlineManifest`: a complete Ref Manifest carried on the item instead of behind a `ref` URL, per the Playlist Extension §3.6 amendment ([display-protocol/dp1#38](https://github.com/display-protocol/dp1/pull/38)), which dp1-js had not picked up. Same schema and same validation as a ref-fetched manifest; integrity comes from the playlist signature, so no `refHash` is involved. This is an extension field, not canonical core — it is validated through the composed overlay, and core `playlist.json` is untouched.
- `PlaylistItemBuilder.inlineManifest(manifest | RefManifestBuilder)`, and both `PlaylistItemBuilder` and `PlaylistBuilder` route to the composed schema when an item carries one, so a malformed nested manifest fails at `build()`.
- Schema provenance is now stated in the README: `src/schema/` tracks the spec repo (`display-protocol/dp1`), which is ahead of `dp1-go` on two points, so the two SDKs currently disagree on a dimensionless `Thumbnail` and on a malformed single-item `inlineManifest`. Both differences are dp1-js following the current spec and should close when dp1-go syncs.
- The per-item overlay is now a single `$defs/PlaylistItemExtension` shared by both composed schemas ([display-protocol/dp1#46](https://github.com/display-protocol/dp1/pull/46)). Previously the single-item schema hand-copied the overlay and omitted `inlineManifest`, so validating one item — the path `dynamicQuery` uses — silently skipped the nested manifest while whole-playlist validation caught it. Reported from this SDK as [dp1#45](https://github.com/display-protocol/dp1/issues/45) and fixed upstream; `ValidatePlaylistItemWithPlaylistsExtension` now enforces it, and the code workaround this branch briefly carried is gone.

### Added (ref manifest: `LocalizedMetadata` model and builder)

- New `LocalizedMetadata` type, `ValidateLocalizedMetadata` leaf validator, and `LocalizedMetadataBuilder` covering the three localizable fields (`title`, `description`, `creditLine`). The schema has always defined `$defs/LocalizedMetadata` for `i18n` values; dp1-js had no model for it.
- `RefManifestBuilder.i18n()` now accepts `LocalizedMetadata` or `LocalizedMetadataBuilder` values and resolves builders, and `.addLocalized(locale, value)` adds one locale at a time.
- `MetadataBuilder.addThumbnail(key, value)` adds one size-keyed thumbnail, matching the existing `.addArtist()`.

### Changed (breaking at compile time: `RefManifest.i18n` element type)

- `RefManifest.i18n` is typed `Record<string, LocalizedMetadata>` instead of `Record<string, Metadata>`. The schema localizes only `title`, `description`, and `creditLine`, so the old type invited callers to put `artists`, `tags`, or `thumbnails` in a locale override, where they carry no defined meaning. A caller passing a full `Metadata` to `.i18n()`, `.addLocalized()`, or a hand-built `RefManifest.i18n` now fails to compile; drop the non-localizable fields. Narrowing the element type alone would not have achieved that — `LocalizedMetadata`'s fields are all optional, so `Metadata` is structurally assignable to it, and TypeScript's excess-property check fires only on fresh object literals. A variable typed `Metadata` would have slipped through. Those three write sites therefore take `LocalizedMetadataOverride` (also exported), which is `LocalizedMetadata` with `artists` / `tags` / `thumbnails` closed off as optional `never`; `tests/build/i18n-types.test-d.ts` pins the behaviour at type-check time. Reading stays unchanged: a guarded value is still usable as a plain `LocalizedMetadata`. This is also a parity fix: `dp1-go` has always modelled the field as `map[string]LocalizedMetadata` (`refmanifest/manifest.go`), with the same three fields. Runtime validation is unchanged — `LocalizedMetadata` does not set `additionalProperties: false`, so existing documents still validate.

### Changed (breaking: `did:pkh` address casing and `chainID` validation)

- `EthereumAddressToDIDPKH` now emits the address in EIP-55 mixed-case checksum form instead of all-lowercase, matching `dp1-go`. Both implementations now produce byte-identical `did:pkh` `kid` strings for the same key, so a consumer comparing a signature's `kid` against a stored identifier (for example `curators[].key`) no longer has to normalize casing first. `EthereumAddressFromDIDPKH` returns the checksummed form for either casing it accepts. A consumer that stored a lowercase `kid` emitted by dp1-js ≤ 2.2.0 and compares it by exact string match will need to re-normalize; note that `EthereumAddressFromDIDPKH` returns `[address, chainID]` rather than a `kid`, so rebuild the identifier with `EthereumAddressToDIDPKH(...EthereumAddressFromDIDPKH(stored))`, or compare at the address level instead.
- `EthereumAddressFromDIDPKH` now validates the EIP-55 checksum instead of trusting the address it was given. Two spellings are accepted: the exact EIP-55 checksummed form, and all-lowercase (which carries no checksum information). Any other spelling is rejected, where it used to be returned as-is. This mirrors the checksum guard `dp1-go` applies after normalizing (`sign/didpkh.go`), so the accept/reject decision now agrees with the Go implementation on every casing of a `0x`-prefixed address. Note this is stricter than `ethers.getAddress`, which enforces the checksum only when a string mixes upper- and lower-case letters. The practical consequence is that a consumer which uppercases `kid` values — for case-insensitive storage, say — will now fail at parse time rather than silently. (An address whose _correct_ checksum form happens to be all-uppercase, such as EIP-55's own `0x52908400098527886E0F7030069857D2E4169EE7`, is of course still accepted; it is checksummed, not uncased.)
- Both `did:pkh` functions now reject a `chainID` whose numeric value is not a positive integer, and `EthereumAddressToDIDPKH` additionally rejects a 40-character address that is not valid hex. (The parser still reads the `chainID` segment with `Number()`, so it accepts non-canonical spellings such as `1e3` or `0x10` that `dp1-go`'s `strconv.Atoi` rejects. That leniency predates this change and is untouched here.) dp1-js ≤ 2.2.0 validated neither, so `SignMultiEIP191(raw, key, 0, …)` and `NewEthereumSigner` would emit a `did:pkh:eip155:0:…` that this library then happily verified; signing with such a `chainID` now throws instead. Any existing document carrying a non-positive `chainID` in its `kid` no longer verifies and must be re-signed — `dp1-go` has always rejected those identifiers, so they were never portable.
- Signature verification is otherwise unchanged: recovered addresses are still compared case-insensitively, so every `kid` with a positive `chainID` that either library has emitted verifies exactly as before. `Eip191Verifier` already parsed the `kid` through `EthereumAddressFromDIDPKH` before recovering, so it inherits the checksum validation above — a `kid` whose address fails EIP-55 is now rejected before recovery instead of verifying. `dp1-go` rejects that same `kid` on its own verification path (`sign/ethereum_verifier.go`), so this closes a gap rather than opening one.

## 2.2.0 — 2026-08-10

### Fixed

- `eip191` verification now parses the Ethereum-standard `r(32) || s(32) || v(1)` signature layout (with `v` normalized from 27/28 to 0/1) instead of noble's recovery-first `recovery || r || s` format. Signatures produced by wallets (`personal_sign` / `eth_sign`) and by `dp1-go` previously failed with `invalid recovery id`, so every wallet-signed document verified as invalid.

### Changed (breaking: eip191 signature wire format)

- `NewEthereumSigner` / `SignMultiEIP191` now emit the Ethereum-standard `r || s || v` layout instead of noble's `recovery || r || s`. That layout is what both wallets and `dp1-go` use; the emitted recovery-id convention is the wallet one, `v` = 27/28 (`dp1-go` emits 0/1, and its verifier normalizes any `v` ≥ 27, so it accepts ours). The previous output was only ever verifiable by dp1-js itself, so the incompatibility runs both ways: eip191 signatures produced by dp1-js ≤ 2.1.0 no longer verify and need re-signing, and signatures produced by this version are rejected by dp1-js ≤ 2.1.0. Pin consistent versions across producers and verifiers. Verification accepts `v` of 0/1 or 27/28, so `dp1-go`-produced signatures are unaffected in either direction.

## 2.1.0 — 2026-07-30

### Added

- `ValidatePlaylist`, `ValidatePlaylistGroup`, `ValidateChannel`, and `ValidatePlaylistWithPlaylistsExtension` accept `{ requireSignatures?: boolean }` (default `true`) so unsigned drafts can be schema-checked before signing.
- Leaf AJV helpers (`ValidateNote`, `ValidateEntity`, `ValidateDisplayPrefs`, `ValidateProvenanceBlock`, …) and fluent builders for leaf blocks and documents (`NoteBuilder`, `PlaylistBuilder`, `ChannelBuilder`, …) exported from the package root.
- Regression tests for stricter validation and merge parity edge cases.
- Playlist Extension scheduling helpers: `parseDisplayAt`, `computeActiveSet`, and `nextDisplayAt` (aligned with Playlist Extension §3.5 / v0.2.0).
- Playlist item type and schema overlay support for item-level `displayAt` (v0.2.0 `$id`s). Scheduling activates automatically when any item includes `displayAt`; `playlist.schedule` is not part of the extension.

### Changed

- Embedded JSON Schema files now match `display-protocol/dp1-go` (`internal/schema/`). Validation is stricter and aligned with the Go reference SDK.
- `DisplayForItem` merge uses field-level overlay semantics from `dp1-go/merge` instead of shallow object assignment.

### Validation (breaking for previously loose payloads)

- `license` must be one of `open`, `token`, or `subscription` when present on playlist items or defaults.
- `provenance.type` is required; `onChain` and `seriesRegistry` require a `contract` object.
- `repro` fields use pattern constraints (for example `seed`, `assetsSHA256`, `frameHash`).
- Ref manifest schema validates structured `metadata`, `controls`, and thumbnail dimensions.
- Channel schema `$id` is `extensions/channels/v1.0.0`; signature role `publisher` is accepted.
