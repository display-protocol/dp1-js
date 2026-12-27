# dp1-js

[![Lint](https://github.com/display-protocol/dp1-js/actions/workflows/lint.yml/badge.svg)](https://github.com/display-protocol/dp1-js/actions/workflows/lint.yml)
[![Test](https://github.com/display-protocol/dp1-js/actions/workflows/test.yml/badge.svg)](https://github.com/display-protocol/dp1-js/actions/workflows/test.yml)

JavaScript SDK for the [DP-1 protocol](https://github.com/display-protocol/dp1) — Node.js 22+, web browsers, and Cloudflare Workers from one dependency-light package.

Provides parsing, schema validation, RFC 8785 JCS canonicalization, payload hashing, Ed25519 and EIP-191 signing/verification, display-preference merging, and `displayAt` scheduling for DP-1 playlists, ref manifests, channels, profiles, and (deprecated) playlist groups. Ships dual ESM/CJS entrypoints through the package root, imports no Node built-ins, and compiles no schema at runtime (see [Runtimes](#runtimes-node-browsers-cloudflare-workers)).

## Install

```bash
npm install dp1-js
```

## Quick Start

### Build an unsigned playlist

```ts
import { PlaylistBuilder, PlaylistItemBuilder, NoteBuilder } from 'dp1-js';

const playlist = new PlaylistBuilder()
  .title('Draft show')
  .addItem(new PlaylistItemBuilder().source('https://example.com/a.html'))
  .note(new NoteBuilder().text('Intermission').durationSeconds(20))
  .build();
```

`build()` schema-validates an unsigned draft (`requireSignatures: false`) and generates stable `id` and `created` values on first call when omitted. `format: uri` follows AJV/`ajv-formats` (absolute URIs, including non-`http(s)` schemes), while runtime fetch policies such as `dynamicQuery` enforce HTTP(S) rules separately.

### Parse and validate

```ts
import { ParseAndValidatePlaylist, ParseAndValidateChannel, ValidatePlaylist } from 'dp1-js';

// Signed documents (multi-sig v1.1+ or legacy v1.0.x); accepts string or Uint8Array/Buffer
const playlist = ParseAndValidatePlaylist(rawPlaylistJSON);
const channel = ParseAndValidateChannel(rawChannelJSON);

// Unsigned drafts before signing
ValidatePlaylist(unsignedJSON, { requireSignatures: false });
```

### Sign with a browser wallet (EIP-191)

A wallet answers asynchronously, so use `SignMultiAsync` (or `SignProfileAsync` for a Profile) with `NewEthereumWalletSigner(address, chainID, signMessage)`. `signMessage` receives the 32-byte digest and must sign those raw bytes with `personal_sign`, not their hex text:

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

With viem, `signMessage` is `message => walletClient.signMessage({ account, message: { raw: message } })`; with ethers, `message => ethersSigner.signMessage(message)`. The returned signature is verified against `address` before returning: a different account or a contract wallet (EIP-1271) throws `ErrSigInvalid`. A rejected prompt passes the wallet's error through.

For programmatic Ed25519 or EIP-191 multi-signatures, use `SignMultiEd25519`, `SignMultiEIP191`, and `VerifyPlaylistSignatures` / `VerifyMultiSignaturesJSON` (pass `VerifyPolicy` with `trustedKids` to establish trust rather than integrity alone). A legacy v1.0.x signature can be checked against trusted keys with `VerifyLegacySignatureJSON(raw, [curatorPublicKey, feedPublicKey])` (throws `ErrNoLegacySignature`, `ErrNoTrustedKeys`, or `ErrSigInvalid`). The SDK verifies `ed25519` and `eip191` entries; `ecdsa-secp256k1` and `ecdsa-p256` fail closed with `ErrUnsupportedAlg` until the spec states their encoding (`RegisterVerifier` lets you supply your own).

### Schedule playback with `displayAt`

When at least one playlist item includes `displayAt`, only the current release window should play:

```ts
import { computeActiveSet, nextDisplayAt, parseDisplayAt } from 'dp1-js';

const playlist = {
  dpVersion: '1.1.0',
  title: 'Daily',
  items: [
    { source: 'https://example.com/intro.html' },
    { source: 'https://example.com/day1.html', displayAt: '2026-07-21T00:00:00' },
    { source: 'https://example.com/day2.html', displayAt: '2026-07-22T00:00:00' },
  ],
};

const now = new Date('2026-07-22T10:00:00Z');
const active = computeActiveSet(playlist, now, 'Asia/Bangkok');
const next = nextDisplayAt(playlist, now, 'Asia/Bangkok');
const release = parseDisplayAt('2026-07-22T00:00:00', 'Asia/Bangkok');
```

Timezone rules (Playlist Extension §3.5.2):

- With `Z` or a colon offset (`+07:00`) → absolute instant
- Without timezone → display-locale wall time (`localTimezone`, or the device timezone)
- Date-only (`2026-07-21`) and compact offsets (`+0700`) are **not** accepted
- DST gap → first valid local instant after the gap; fold → earlier of the two instants

`parseDisplayAt` throws on malformed input. `computeActiveSet` / `nextDisplayAt` skip unresolvable `displayAt` values per §3.5.5.

## Runtimes: Node, browsers, Cloudflare Workers

Validation never compiles a schema at runtime. AJV normally builds each validator with `new Function(...)` on first use, which throws `Code generation from strings disallowed for this context` on workerd and other runtimes that disable dynamic codegen — and only there, so a green Node test run says nothing about it ([#24](https://github.com/display-protocol/dp1-js/issues/24)). The schemas are instead compiled to plain JavaScript ([AJV standalone](https://ajv.js.org/standalone.html)) when the package is built, so validation, every builder's `build()`, and every `ParseAndValidate*` work unchanged on Workers and under a browser's content security policy.

No part of the package needs Node. Signing, verification, canonicalization, and the dynamic-query client are written against `Uint8Array`, Web Crypto's random source, `fetch`, and `@noble/curves` / `@noble/hashes`, so the same published build runs in Node, in a web browser, and on Cloudflare Workers — with or without `nodejs_compat`. A bundler resolves it for a browser with no polyfills, and a Worker needs no compatibility flag for it.

What differs by runtime, and only this:

- **Returned bytes.** `JcsTransform`, `Ed25519PublicKeyFromDIDKey`, and a signer's `sign()` return a `Buffer` where the runtime has one (Node, and Workers under `nodejs_compat`), and a plain `Uint8Array` anywhere else. The bytes are identical, and `RuntimeBytes` follows the consumer's typings. Inputs accept a `Uint8Array` (including `Buffer`) or a string everywhere.
- **Key containers.** Every runtime reads an Ed25519 key as PKCS#8 / SPKI DER (bytes, or hex/base64 for a private key), as an unencrypted PEM (string for public, `{ key: pem }` for private), as a `{ key, format: 'jwk' }` descriptor, or as a `KeyObject`. In a browser, `crypto.subtle.exportKey('pkcs8', key)` and `exportKey('spki', key)` give the DER. On Node, anything else `node:crypto` reads (an encrypted PEM with `passphrase`, or a `CryptoKey` on Node 22.3+; on 22.0–22.2 pass a `KeyObject`) also works.
- **The dynamic-query endpoint policy.** The scheme, user-info, fragment, and literal-address checks run everywhere. Refusing a host _name_ that resolves to a non-public address needs a system resolver, which only Node-like runtimes have (a Worker with `nodejs_compat` is one); a browser, or a Worker without it, cannot learn the address `fetch` will connect to, so there the request goes ahead under the platform's own network rules.

Signatures and verdicts do not differ: Ed25519 signing is deterministic, and verification applies the same strict (cofactorless) check as OpenSSL and Go's `crypto/ed25519`, so a document gets the same answer from `dp1-js` on every runtime and from `dp1-go`.

AJV is a build-time dependency only; installing `dp1-js` pulls in `@noble/curves` and `@noble/hashes` and nothing else. CI runs the test suite on Node, in Chromium (`npm run test:browser`), and in workerd (`npm run test:workers`), and `npm run smoke:workerd` runs the built package inside `wrangler dev --local` on a Worker with no `nodejs_compat` flag. Test files named `*.node.test.ts` need Node itself and run there only; everything else must pass on all three.

## Schema provenance and parity

Embedded JSON Schema files under `src/schema/` are byte-identical copies of [`display-protocol/dp1`](https://github.com/display-protocol/dp1) at the commit named in `src/schema/dp1-commit.txt`. The core version the spec's `core/latest` names (currently **v1.2.0**) is embedded at `src/schema/core/`, and each earlier frozen version under its own segment (`src/schema/core/v1.1.0/`); validation uses the current one for every 1.x document, since a minor version never invalidates a previously valid document. The earlier Ref Manifest stays compiled in because the channels extension references `Entity` from the v1.1.0 `$id`. `scripts/check-schema-sync.sh <dp1-checkout>` fails when a schema has drifted from that commit, when an upstream schema is missing locally, or when a local file has no upstream counterpart; `--write` copies the pinned files in (TypeScript types, builders, merge rules, and tests still need a hand-written port). A `Schema sync` CI job runs the check on every change under `src/schema/`.

**Parity with dp1-go.** `dp1-go` pins the same schemas to the same commit (`internal/schema/dp1-commit.txt`, [`check-schema-sync.sh`](https://github.com/display-protocol/dp1-go/blob/main/scripts/check-schema-sync.sh)), so both SDKs agree schema-for-schema. `src/schema/core/playlist-group.json` is the one exception to the provenance rule above: the spec removed the Playlist-Group object ([dp1#41](https://github.com/display-protocol/dp1/pull/41)), so that file has no upstream counterpart and is retained from `dp1-go` for backward compatibility — both SDKs list it as a named exception in their sync script.

### Playlist-Group is deprecated

The DP-1 spec removed the Playlist-Group (Exhibition) object in [dp1#41](https://github.com/display-protocol/dp1/pull/41) — channels superseded it before production use. Every Playlist-Group export is marked `@deprecated` (`parsePlaylistGroup`, `PlaylistGroupDocument`, `PlaylistGroupBuilder`, `ValidatePlaylistGroup`, `ParseAndValidatePlaylistGroup`, `VerifyPlaylistGroupSignatures`, `SchemaHooks.PlaylistGroupSchemaValidate`, `ErrorCode.PlaylistGroupInvalid`, and `PlaylistGroup`). Existing documents still parse, validate, and verify; use the channels extension (`ChannelBuilder`, `ValidateChannel`, `VerifyChannelSignatures`) for new work. Removal is deferred to a major release coordinated with `dp1-go`.

See [CHANGELOG.md](./CHANGELOG.md) for breaking validation changes (including optional `Thumbnail` `w`/`h` per [dp1#44](https://github.com/display-protocol/dp1/pull/44)).

## Tree-shaking (`"sideEffects": false`)

The package declares `"sideEffects": false`, letting bundlers drop what a consumer does not import — most notably the ~853 KB Ajv validator chunk, which a parse-only consumer never touches (bundling `parsePlaylist` alone drops from ~915 KB to ~1.3 KB). That claim holds only while nothing hand-written in `src/` runs at import time, so the built-in `ed25519` and `eip191` verifiers register lazily on first read of the registry rather than at module scope; a verifier passed to `RegisterVerifier` always wins regardless of registration order. Note that `*Builder.build()` schema-validates, so builder imports keep the validator chunk. `tests/package.test.ts` pins the flag, lazy registration, precedence orderings, and the bundled tree-shake itself.

One import-time side effect remains in generated code: Ajv writes `validateNN.evaluated = {...}` metadata at the top level of `src/validate/generated/validators.js`. Only `unevaluatedProperties` / `unevaluatedItems` read it, no schema here uses either, and `scripts/generate-validators.mjs` fails the build if one starts to — at which point the `sideEffects` claim must be narrowed rather than silently mis-validating in a consumer's bundle.

## Development

Requires **Node.js 22+** and **npm**.

```bash
npm install
npm run lint
npm run type-check
npm test
```

- **`npm run generate:validators`:** precompiles `src/schema/*.json` (plus derived `-unsigned` variants for `{ requireSignatures: false }`) into gitignored `src/validate/generated/`. Run automatically by `prepare`, `build`, `test`, and `type-check` — regenerate on schema changes, never hand-edit.
- **`npm run smoke:workerd`:** builds the package, installs it into a throwaway Worker, and runs it under `wrangler dev --local` with no `nodejs_compat` flag (needs network access for wrangler install).
- **`npm run check:packaging`:** builds the package and runs `publint --strict` and `attw --pack .` over the publishable tarball (also runs in CI and `publish.yml`).
- **`bash scripts/check-schema-sync.sh <dp1-checkout>`:** verifies `src/schema/` against `src/schema/dp1-commit.txt` (`--write` syncs pinned upstream files).
