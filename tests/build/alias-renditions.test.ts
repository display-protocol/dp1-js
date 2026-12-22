// Entity.alias (Ref Manifest §4.2) and item renditions[] (Playlists extension §3.9), dp1#66.
// Fixtures under tests/fixtures/dp1 are byte copies of the spec's examples.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ChannelBuilder,
  EntityBuilder,
  MetadataBuilder,
  PlaylistBuilder,
  PlaylistItemBuilder,
  RefManifestBuilder,
  ValidatePlaylistItemWithPlaylistsExtension,
  parsePlaylist,
} from '../../src/index.js';

const items = join(__dirname, '../fixtures/dp1/playlists/items');
const fixture = (name: string) => JSON.parse(readFileSync(join(items, name), 'utf8'));
const unsigned = { requireSignatures: false };
const playlistOf = (item: unknown, extra: object = {}) => ({
  dpVersion: '1.2.0',
  title: 'T',
  items: [item],
  ...extra,
});
const isSchemaError = (err: unknown) => Array.isArray((err as { details?: unknown }).details);
const rendition = {
  uri: 'https://stream.example.com/video.m3u8',
  mediaType: 'application/vnd.apple.mpegurl',
};

test("dp1's alias and renditions examples are accepted and keep both fields", () => {
  for (const name of ['item-with-entity-alias.json', 'item-with-renditions.json']) {
    const item = fixture(name);
    assert.doesNotThrow(() => ValidatePlaylistItemWithPlaylistsExtension(item), name);
    assert.deepEqual(
      (parsePlaylist(playlistOf(item), unsigned) as { items: unknown[] }).items[0],
      item,
      name
    );
  }
});

test('parsePlaylist refuses dp1’s rejected examples', () => {
  for (const name of [
    'entity-alias-empty.json',
    'rendition-media-type-not-mime.json',
    'rendition-missing-media-type.json',
    'rendition-missing-uri.json',
  ])
    assert.throws(
      () => parsePlaylist(playlistOf(fixture(`rejected/${name}`)), unsigned),
      isSchemaError,
      name
    );
});

test('parsePlaylist refuses malformed renditions and curator alias', () => {
  const source = 'https://a.example/v.mp4';
  for (const renditions of [[], {}, 'x', [{ ...rendition, uri: 'relative/path.m3u8' }]])
    assert.throws(() => parsePlaylist(playlistOf({ source, renditions }), unsigned), isSchemaError);
  for (const alias of ['', 1, null])
    assert.throws(
      () => parsePlaylist(playlistOf({ source }, { curators: [{ name: 'A', alias }] }), unsigned),
      isSchemaError
    );
});

test('PlaylistItemBuilder keeps and validates renditions', () => {
  const item = new PlaylistItemBuilder()
    .source('https://a.example/v.mp4')
    .addRendition(rendition)
    .build();
  assert.deepEqual(item.renditions, [rendition]);
  assert.throws(() =>
    new PlaylistItemBuilder().source('https://a.example/v.mp4').renditions([]).build()
  );
  assert.throws(() =>
    new PlaylistItemBuilder()
      .source('https://a.example/v.mp4')
      .addRendition({ ...rendition, mediaType: 'hls' })
      .build()
  );
  const playlist = new PlaylistBuilder().title('T').addItem(item).build();
  assert.deepEqual(playlist.items[0]?.renditions, [rendition]);
});

test('EntityBuilder keeps alias, refuses an empty one, and builds a 1.5.0 manifest', () => {
  const entity = new EntityBuilder().name('Maren Quillfeather').alias('quill').build();
  assert.equal(entity.alias, 'quill');
  // Refused as given: coercing would publish 'null' or '1' as a display name.
  for (const alias of ['', 1, true, null, {}, []])
    assert.throws(
      () =>
        new EntityBuilder()
          .name('A')
          .alias(alias as never)
          .build(),
      isSchemaError
    );
  const manifest = new RefManifestBuilder()
    .metadata(new MetadataBuilder().title('W').addArtist(entity))
    .build();
  assert.equal(manifest.refVersion, '1.5.0');
  assert.equal(manifest.metadata?.artists?.[0]?.alias, 'quill');
});

test('ChannelBuilder keeps curator alias and refuses an empty one', () => {
  const channel = () =>
    new ChannelBuilder().slug('c').title('C').addPlaylist('https://a.example/p.json');
  const ok = channel().addCurator({ name: 'A', alias: 'a' }).build();
  assert.equal(ok.curators?.[0]?.alias, 'a');
  assert.throws(() => channel().publisher({ name: 'A', alias: '' }).build());
});
