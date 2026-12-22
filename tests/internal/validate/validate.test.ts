import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bytesOf } from '../../support/bytes.js';
import {
  Playlist,
  PlaylistWithPlaylistsExtension,
  PlaylistGroup,
  RefManifest,
  ChannelsExtension,
  PlaylistsExtensionFragment,
  PlaylistItem,
  PlaylistItemWithPlaylistsExtension,
} from '../../../src/validate/index.js';
import { ErrValidation } from '../../../src/errors.js';

test('Validators_minimalValid', () => {
  assert.doesNotThrow(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a"}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.doesNotThrow(() =>
    PlaylistGroup(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","title":"g","playlists":["https://p"],"created":"2025-01-01T00:00:00Z","signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","role":"feed","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.doesNotThrow(() =>
    RefManifest(
      bytesOf('{"refVersion":"0.1.0","id":"r","created":"2025-01-01T00:00:00Z","locale":"en"}')
    )
  );
  assert.doesNotThrow(() =>
    ChannelsExtension(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","slug":"s","title":"c","version":"1.0.0","created":"2025-01-01T00:00:00Z","playlists":["https://p"],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.doesNotThrow(() => PlaylistsExtensionFragment(bytesOf('{"summary":"x"}')));
  assert.doesNotThrow(() => PlaylistItem(bytesOf('{"source":"https://example.com/a"}')));
  assert.doesNotThrow(() =>
    PlaylistWithPlaylistsExtension(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a"}],"summary":"x","signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

test('Playlist_MissingSignature', () => {
  assert.throws(() =>
    Playlist(bytesOf('{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a"}]}'))
  );
  // Default requireSignatures is true (same as omitting the option).
  assert.throws(() =>
    Playlist(bytesOf('{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a"}]}'), {
      requireSignatures: true,
    })
  );
});

test('Playlist_requireSignaturesFalse_acceptsUnsignedValid', () => {
  assert.doesNotThrow(() =>
    Playlist(bytesOf('{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a"}]}'), {
      requireSignatures: false,
    })
  );
});

test('Playlist_requireSignaturesFalse_stillEnforcesSchema', () => {
  assert.throws(() =>
    Playlist(bytesOf('{"dpVersion":"1.1.0","title":"","items":[{"source":"https://a"}]}'), {
      requireSignatures: false,
    })
  );
  assert.throws(() =>
    Playlist(bytesOf('{"dpVersion":"1.1.0","title":"x","items":[]}'), {
      requireSignatures: false,
    })
  );
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a","license":"invalid"}]}'
      ),
      { requireSignatures: false }
    )
  );
});

test('Playlist_requireSignaturesFalse_acceptsSignedDocs', () => {
  assert.doesNotThrow(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a"}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      ),
      { requireSignatures: false }
    )
  );
});

test('PlaylistGroup_MissingSignature', () => {
  assert.throws(() =>
    PlaylistGroup(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","title":"g","playlists":["https://p"],"created":"2025-01-01T00:00:00Z"}'
      )
    )
  );
});

test('PlaylistGroup_requireSignaturesFalse_acceptsUnsignedValid', () => {
  assert.doesNotThrow(() =>
    PlaylistGroup(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","title":"g","playlists":["https://p"],"created":"2025-01-01T00:00:00Z"}'
      ),
      { requireSignatures: false }
    )
  );
});

test('PlaylistGroup_requireSignaturesFalse_stillEnforcesSchema', () => {
  assert.throws(() =>
    PlaylistGroup(
      bytesOf(
        '{"id":"not-uuid","title":"g","playlists":["https://p"],"created":"2025-01-01T00:00:00Z"}'
      ),
      { requireSignatures: false }
    )
  );
});

test('ChannelsExtension_MissingSignature', () => {
  assert.throws(() =>
    ChannelsExtension(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","slug":"s","title":"c","version":"1.0.0","created":"2025-01-01T00:00:00Z","playlists":["https://p"]}'
      )
    )
  );
});

test('ChannelsExtension_requireSignaturesFalse_acceptsUnsignedValid', () => {
  assert.doesNotThrow(() =>
    ChannelsExtension(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","slug":"s","title":"c","version":"1.0.0","created":"2025-01-01T00:00:00Z","playlists":["https://p"]}'
      ),
      { requireSignatures: false }
    )
  );
});

test('ChannelsExtension_requireSignaturesFalse_stillEnforcesSchema', () => {
  assert.throws(() =>
    ChannelsExtension(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","slug":"bad slug","title":"c","version":"1.0.0","created":"2025-01-01T00:00:00Z","playlists":["https://p"]}'
      ),
      { requireSignatures: false }
    )
  );
});

test('PlaylistWithPlaylistsExtension_requireSignaturesFalse_acceptsUnsignedWithSummary', () => {
  assert.doesNotThrow(() =>
    PlaylistWithPlaylistsExtension(
      {
        dpVersion: '1.1.0',
        title: 'x',
        items: [{ source: 'https://a' }],
        summary: 'curatorial note',
      },
      { requireSignatures: false }
    )
  );
  assert.throws(() =>
    PlaylistWithPlaylistsExtension({
      dpVersion: '1.1.0',
      title: 'x',
      items: [{ source: 'https://a' }],
      summary: 'curatorial note',
    })
  );
});

test('Playlist_validationFailures', () => {
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"title":"x","items":[{"source":"https://a"}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"","items":[{"source":"https://a"}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.0","title":"x","items":[{"source":"https://a"}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

test('PlaylistGroup_validationFailures', () => {
  assert.throws(() =>
    PlaylistGroup(
      bytesOf(
        '{"title":"g","playlists":["https://p"],"created":"2025-01-01T00:00:00Z","signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","role":"feed","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
  assert.throws(() =>
    PlaylistGroup(
      bytesOf(
        '{"id":"not-uuid","title":"g","playlists":["https://p"],"created":"2025-01-01T00:00:00Z","signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","role":"feed","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

test('RefManifest_validationFailures', () => {
  assert.throws(() =>
    RefManifest(bytesOf('{"id":"r","created":"2025-01-01T00:00:00Z","locale":"en"}'))
  );
  assert.throws(() =>
    RefManifest(
      bytesOf('{"refVersion":"0.1","id":"r","created":"2025-01-01T00:00:00Z","locale":"en"}')
    )
  );
});

test('ChannelsExtension_validationFailures', () => {
  assert.throws(() =>
    ChannelsExtension(
      bytesOf(
        '{"id":"x","slug":"bad slug","title":"c","version":"1.0.0","created":"2025-01-01T00:00:00Z","playlists":["https://p"],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

test('ChannelsExtension_acceptsPublisherRole', () => {
  assert.doesNotThrow(() =>
    ChannelsExtension(
      bytesOf(
        '{"id":"385f79b6-a45f-4c1c-8080-e93a192adccc","slug":"s","title":"c","version":"1.0.0","created":"2025-01-01T00:00:00Z","playlists":["https://p"],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","role":"publisher","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

test('Playlist_rejectsInvalidLicenseMode', () => {
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a","license":"invalid"}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

test('Playlist_rejectsProvenanceWithoutType', () => {
  assert.throws(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.1.0","title":"x","items":[{"source":"https://a","provenance":{"contract":{"chain":"evm"}}}],"signatures":[{"alg":"ed25519","kid":"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK","ts":"2025-01-01T00:00:00Z","payload_hash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","role":"curator","sig":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]}'
      )
    )
  );
});

const sampleSignature = {
  alg: 'ed25519',
  kid: 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK',
  ts: '2025-01-01T00:00:00Z',
  payload_hash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  role: 'curator',
  sig: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
};

function signedPlaylist(doc: Record<string, unknown>) {
  return bytesOf(JSON.stringify({ ...doc, signatures: [sampleSignature] }));
}

test('Playlist_acceptsLicenseModes', () => {
  for (const license of ['open', 'token', 'subscription']) {
    assert.doesNotThrow(() =>
      Playlist(
        signedPlaylist({
          dpVersion: '1.1.0',
          title: 'x',
          items: [{ source: 'https://a', license }],
        })
      )
    );
  }
});

test('Playlist_acceptsValidProvenanceOnChain', () => {
  assert.doesNotThrow(() =>
    Playlist(
      signedPlaylist({
        dpVersion: '1.1.0',
        title: 'x',
        items: [
          {
            source: 'https://a',
            provenance: { type: 'onChain', contract: { chain: 'evm', address: '0xabc' } },
          },
        ],
      })
    )
  );
});

test('Playlist_rejectsProvenanceOnChainWithoutContract', () => {
  assert.throws(() =>
    Playlist(
      signedPlaylist({
        dpVersion: '1.1.0',
        title: 'x',
        items: [{ source: 'https://a', provenance: { type: 'onChain' } }],
      })
    )
  );
});

test('Playlist_acceptsLegacySignatureField', () => {
  assert.doesNotThrow(() =>
    Playlist(
      bytesOf(
        '{"dpVersion":"1.0.0","title":"x","items":[{"source":"https://a"}],"signature":"ed25519:ab"}'
      )
    )
  );
});

test('Playlist_rejectsInvalidReproSeed', () => {
  assert.throws(() =>
    Playlist(
      signedPlaylist({
        dpVersion: '1.1.0',
        title: 'x',
        items: [{ source: 'https://a', repro: { seed: 'not-hex' } }],
      })
    )
  );
});

test('RefManifest_acceptsMetadataWithThumbnail', () => {
  assert.doesNotThrow(() =>
    RefManifest(
      bytesOf(
        '{"refVersion":"0.1.0","id":"r","created":"2025-01-01T00:00:00Z","locale":"en","metadata":{"title":"Work","thumbnails":{"default":{"uri":"https://example.com/t.jpg","w":320,"h":180}}}}'
      )
    )
  );
});

test('RefManifest_acceptsThumbnailWithoutDimensions', () => {
  assert.doesNotThrow(() =>
    RefManifest(
      bytesOf(
        '{"refVersion":"0.1.0","id":"r","created":"2025-01-01T00:00:00Z","locale":"en","metadata":{"thumbnails":{"default":{"uri":"https://example.com/t.jpg"}}}}'
      )
    )
  );
});

test('RefManifest_rejectsThumbnailMissingUri', () => {
  assert.throws(() =>
    RefManifest(
      bytesOf(
        '{"refVersion":"0.1.0","id":"r","created":"2025-01-01T00:00:00Z","locale":"en","metadata":{"thumbnails":{"default":{"w":320,"h":180}}}}'
      )
    )
  );
});

test('RefManifest_rejectsNonPositiveThumbnailDimensions', () => {
  assert.throws(() =>
    RefManifest(
      bytesOf(
        '{"refVersion":"0.1.0","id":"r","created":"2025-01-01T00:00:00Z","locale":"en","metadata":{"thumbnails":{"default":{"uri":"https://example.com/t.jpg","w":0,"h":180}}}}'
      )
    )
  );
});

test('PlaylistsExtensionFragment_validationFailures', () => {
  assert.throws(() => PlaylistsExtensionFragment(bytesOf('{"summary":""}')));
});

test('PlaylistItem_OK_and_invalid', () => {
  assert.doesNotThrow(() => PlaylistItem(bytesOf('{"source":"https://example.com/a"}')));
  assert.throws(
    () => PlaylistItem(bytesOf('{}')),
    err => {
      if (!(err instanceof Error)) return false;
      const details = (err as { details?: unknown }).details;
      return (
        err.cause === ErrValidation &&
        Array.isArray(details) &&
        typeof details[0] === 'object' &&
        details[0] !== null &&
        'path' in details[0] &&
        'message' in details[0]
      );
    }
  );
});

test('PlaylistItemWithPlaylistsExtension_OK_and_displayAt', () => {
  assert.doesNotThrow(() =>
    PlaylistItemWithPlaylistsExtension(bytesOf('{"source":"https://example.com/a"}'))
  );
  assert.doesNotThrow(() =>
    PlaylistItemWithPlaylistsExtension(
      bytesOf('{"source":"https://example.com/a","displayAt":"2026-07-21T00:00:00Z"}')
    )
  );
  assert.doesNotThrow(() =>
    PlaylistItemWithPlaylistsExtension(
      bytesOf('{"source":"https://example.com/a","displayAt":"2026-07-21T00:00:00"}')
    )
  );
  assert.throws(
    () => PlaylistItemWithPlaylistsExtension(bytesOf('{}')),
    err => {
      return err instanceof Error && err.cause === ErrValidation;
    }
  );
  assert.throws(
    () =>
      PlaylistItemWithPlaylistsExtension(
        bytesOf('{"source":"https://example.com/a","displayAt":null}')
      ),
    err => err instanceof Error && err.cause === ErrValidation
  );
  assert.throws(
    () =>
      PlaylistItemWithPlaylistsExtension(
        bytesOf('{"source":"https://example.com/a","displayAt":""}')
      ),
    err => err instanceof Error && err.cause === ErrValidation
  );
  assert.throws(
    () =>
      PlaylistItemWithPlaylistsExtension(
        bytesOf('{"source":"https://example.com/a","displayAt":"not-a-date"}')
      ),
    err => err instanceof Error && err.cause === ErrValidation
  );
  assert.throws(
    () =>
      PlaylistItemWithPlaylistsExtension(
        bytesOf('{"source":"https://example.com/a","displayAt":"2026-07-21"}')
      ),
    err => err instanceof Error && err.cause === ErrValidation
  );
  assert.throws(
    () =>
      PlaylistItemWithPlaylistsExtension(
        bytesOf('{"source":"https://example.com/a","displayAt":123}')
      ),
    err => err instanceof Error && err.cause === ErrValidation
  );
});

const sampleManifest = {
  refVersion: '0.1.0',
  id: 'r',
  created: '2025-01-01T00:00:00Z',
  locale: 'en',
  metadata: { title: 'Work', thumbnails: { default: { uri: 'https://example.com/t.jpg' } } },
};

test('PlaylistWithPlaylistsExtension_validatesItemInlineManifest', () => {
  assert.doesNotThrow(() =>
    PlaylistWithPlaylistsExtension(
      signedPlaylist({
        dpVersion: '1.1.0',
        title: 'x',
        items: [{ source: 'https://a', inlineManifest: sampleManifest }],
      })
    )
  );
  // The nested manifest is held to the core ref-manifest schema: `locale` is required,
  // and a malformed thumbnail inside it fails the whole playlist.
  for (const manifest of [
    { ...sampleManifest, locale: undefined },
    { ...sampleManifest, refVersion: 'nope' },
    {
      ...sampleManifest,
      metadata: { thumbnails: { default: { uri: 'https://example.com/t.jpg', w: 0 } } },
    },
  ]) {
    assert.throws(
      () =>
        PlaylistWithPlaylistsExtension(
          signedPlaylist({
            dpVersion: '1.1.0',
            title: 'x',
            items: [{ source: 'https://a', inlineManifest: manifest }],
          })
        ),
      err => err instanceof Error && err.cause === ErrValidation,
      JSON.stringify(manifest)
    );
  }
});

test('PlaylistItemWithPlaylistsExtension_enforcesInlineManifest', () => {
  // The single-item overlay shares $defs/PlaylistItemExtension with the playlist-level
  // schema, so a nested manifest is checked on this path too (display-protocol/dp1#45).
  assert.doesNotThrow(() =>
    PlaylistItemWithPlaylistsExtension(
      bytesOf(JSON.stringify({ source: 'https://a', inlineManifest: sampleManifest }))
    )
  );
  for (const manifest of [
    { ...sampleManifest, locale: undefined },
    { ...sampleManifest, refVersion: 'nope' },
    {
      ...sampleManifest,
      metadata: { thumbnails: { default: { uri: 'https://example.com/t.jpg', w: 0 } } },
    },
  ]) {
    assert.throws(
      () =>
        PlaylistItemWithPlaylistsExtension(
          bytesOf(JSON.stringify({ source: 'https://a', inlineManifest: manifest }))
        ),
      err => err instanceof Error && err.cause === ErrValidation,
      JSON.stringify(manifest)
    );
  }
});

test('RefManifest_i18nTakesLocalizedMetadata', () => {
  assert.doesNotThrow(() =>
    RefManifest(
      bytesOf(
        JSON.stringify({
          ...sampleManifest,
          i18n: { fr: { title: 'Œuvre', description: 'Une description', creditLine: 'Crédit' } },
        })
      )
    )
  );
  assert.throws(() =>
    RefManifest(bytesOf(JSON.stringify({ ...sampleManifest, i18n: { fr: { title: 42 } } })))
  );
});
