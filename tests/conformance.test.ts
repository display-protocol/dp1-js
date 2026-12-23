// Spec behaviour found missing by the DP-1 SDK conformance audit (2026-12-23), spec b0ea9c1.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bytesOf, concatBytes } from './support/bytes.js';
import { generateEd25519KeyPair } from './support/keys.js';
import {
  AcceptProfile,
  CheckChainIDs,
  ContractBuilder,
  ContractNetwork,
  DisplayForItem,
  DurationForItem,
  HydrateDynamicQueryString,
  JcsTransform,
  ManifestForItem,
  ParseDPVersion,
  PlaylistItemBuilder,
  PlaylistItemsFromDynamicQuery,
  SignMultiEd25519,
  SignProfile,
  TokenKey,
  ValidateContract,
  NewEd25519Signer,
  ValidatePlaylist,
  ValidatePlaylistItem,
  ValidateProvenanceBlock,
  VerifiedProfileSigners,
  VerifyMultiSignaturesJSON,
} from '../src/index.js';

const key = generateEd25519KeyPair();
const ts = '2026-12-01T00:00:00Z';
const unsigned = { requireSignatures: false };
const playlist = (extra: Record<string, unknown> = {}, item: Record<string, unknown> = {}) =>
  JSON.stringify({
    dpVersion: '1.2.0',
    title: 'A',
    items: [{ source: 'https://example.com/a', ...item }],
    ...extra,
  });

test('display: inlineManifest sits below ref and above defaults', () => {
  const inline = { controls: { display: { scaling: 'fill', loop: false } } };
  const item = { inlineManifest: inline };
  const defaults = { display: { scaling: 'fit', loop: true } };
  assert.deepEqual(DisplayForItem(defaults, null, item)[0], { scaling: 'fill', loop: false });
  const ref = { controls: { display: { scaling: 'stretch' } } };
  assert.deepEqual(DisplayForItem(defaults, ref, item)[0], { scaling: 'stretch', loop: false });
  assert.equal(ManifestForItem(null, item), inline);
  assert.equal(ManifestForItem(ref, item), ref);
  assert.equal(ManifestForItem(null, {}), null);
});

test('duration: item, then override, then defaults', () => {
  const def = { duration: 300 };
  assert.equal(DurationForItem(def, { override: { duration: 180 } }), 180);
  assert.equal(DurationForItem(def, { override: '{"duration":180}' }), 180);
  assert.equal(DurationForItem(def, { duration: 60, override: { duration: 180 } }), 60);
  assert.equal(DurationForItem(def, { override: { duration: 'x' } }), 300);
});

test('dynamicQuery hydration replaces every template or refuses', () => {
  for (const query of [
    'a={{constructor}}',
    'a={{toString}}',
    'a={{ limit }}',
    'a={{viewer-address}}',
  ])
    assert.throws(() => HydrateDynamicQueryString(query, { limit: '1' }), /missing params/, query);
  // Braces inside a supplied value are data, not a template.
  assert.equal(HydrateDynamicQueryString('a={{a}}', { a: '{{b}}' }), 'a={{b}}');
});

const dq = {
  profile: 'https-json-v1',
  endpoint: 'https://93.184.216.34/items',
  responseMapping: { itemsPath: 'items' },
};

function client(handler: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = async (url: unknown, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
  return { calls, client: { fetch: fetchImpl as typeof fetch } };
}

const redirectTo = (location: string, status = 302) =>
  new Response(null, { status, headers: { Location: location } });
const items = (body = '{"items":[]}') => new Response(body);

test('dynamicQuery: a redirect to a refused address is not requested', async () => {
  for (const target of ['https://127.0.0.1/x', 'http://93.184.216.34/x', 'https://[::1]/x']) {
    const stub = client(() => redirectTo(target));
    await assert.rejects(
      () => PlaylistItemsFromDynamicQuery(undefined, dq, {}, stub.client, null),
      /endpoint policy/,
      target
    );
    assert.equal(stub.calls.length, 1, target);
  }
});

test('dynamicQuery: an allowed redirect is followed as fetch would', async () => {
  const stub = client(url =>
    url.endsWith('/items') ? redirectTo('https://93.184.216.35/next') : items()
  );
  const query = { ...dq, method: 'POST', query: '{}', headers: { Authorization: 'Bearer t' } };
  await PlaylistItemsFromDynamicQuery(undefined, query, {}, stub.client, null);
  const [, second] = stub.calls;
  assert.equal(second.url, 'https://93.184.216.35/next');
  assert.equal(second.init.method, 'GET');
  assert.equal(second.init.body, undefined);
  assert.equal(new Headers(second.init.headers).get('Authorization'), null);
});

test('dynamicQuery: redirect loops end', async () => {
  const stub = client(() => redirectTo('/items'));
  await assert.rejects(
    () => PlaylistItemsFromDynamicQuery(undefined, dq, {}, stub.client, null),
    /more than 5 redirects/
  );
  assert.equal(stub.calls.length, 6);
});

test('dynamicQuery: non-public address ranges are refused', async () => {
  const hosts = [
    '100.64.0.1',
    '198.18.0.1',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '[64:ff9b::7f00:1]',
    '[64:ff9b::10.0.0.1]',
  ];
  for (const host of hosts) {
    const stub = client(() => items());
    await assert.rejects(
      () =>
        PlaylistItemsFromDynamicQuery(
          undefined,
          { ...dq, endpoint: `https://${host}/x` },
          {},
          stub.client,
          null
        ),
      /non-public/,
      host
    );
  }
  const stub = client(() => items());
  await PlaylistItemsFromDynamicQuery(
    undefined,
    { ...dq, endpoint: 'https://[64:ff9b::5db8:d822]/x' },
    {},
    stub.client,
    null
  );
  assert.equal(stub.calls.length, 1);
});

test('dynamicQuery: any errors value fails a GraphQL response', async () => {
  const graphql = { ...dq, profile: 'graphql-v1', responseMapping: { itemsPath: 'data.items' } };
  for (const errors of ['"boom"', '{}', 'false', '[null]']) {
    const stub = client(() => items(`{"data":{"items":[]},"errors":${errors}}`));
    await assert.rejects(
      () => PlaylistItemsFromDynamicQuery(undefined, graphql, {}, stub.client, null),
      /graphql/,
      errors
    );
  }
});

test('dynamicQuery: an item with a rounded seriesId or a non-finite number is discarded', async () => {
  const contract = '{"chain":"evm","address":"0xab","seriesId":9007199254740993}';
  const source = '"source":"https://example.com/a"';
  const body = `{"items":[{${source},"provenance":{"type":"onChain","contract":${contract}}},{${source},"duration":1e400},{${source}}]}`;
  const errors: string[] = [];
  const stub = client(() => items(body));
  const out = await PlaylistItemsFromDynamicQuery(undefined, dq, {}, stub.client, {
    onInvalidItem: error => errors.push(error.message),
  });
  assert.equal(out.length, 1);
  assert.match(errors[0], /seriesId/);
  assert.match(errors[1], /non-finite/);
});

test('validation refuses numbers, formats and builders the spec does not allow', () => {
  assert.doesNotThrow(() => ValidatePlaylist(playlist(), unsigned));
  assert.throws(() => ValidatePlaylist(playlist().replace('"A"', '"A","zz":1e400'), unsigned));
  assert.throws(() =>
    new PlaylistItemBuilder().source('https://a.b').durationSeconds(Infinity).build()
  );
  assert.throws(() =>
    new PlaylistItemBuilder().source('https://a.b').override({ duration: NaN }).build()
  );

  const item = (extra: Record<string, unknown>) => () =>
    ValidatePlaylist(playlist({}, extra), unsigned);
  for (const source of ['a:', 'a:?q#f', 'https://[::1]:8/x', 'https://u:p@h:1/', 'mailto:a@b.c'])
    assert.doesNotThrow(item({ source }), source);
  for (const source of [
    'https://x:abc/',
    '//x/y',
    'a:b c',
    'https://[::1/',
    'https://[zz]/',
    'a:#b#c',
  ])
    assert.throws(item({ source }), source);

  assert.throws(item({ id: 'urn:uuid:385f79b6-a45f-4c1c-8080-e93a192adccc' }));
  const created = (value: string) => () => ValidatePlaylist(playlist({ created: value }), unsigned);
  for (const value of [
    '2026-01-01T00:00:00Z',
    '2026-01-01t00:00:00.5+07:00',
    '2016-12-31T23:59:60Z',
  ])
    assert.doesNotThrow(created(value), value);
  for (const value of [
    '2026-01-01 00:00:00Z',
    '2026-01-01T00:00:00+0000',
    '2026-01-01T00:00:00+00',
    '2026-02-30T00:00:00Z',
  ])
    assert.throws(created(value), value);
});

async function signed(raw: string) {
  const sig = await SignMultiEd25519(playlist(), key.privateKey, 'feed', ts);
  return raw.replace(/\}$/, `,"signatures":[${JSON.stringify(sig)}]}`);
}

test('signing and verification refuse duplicate member names', async () => {
  const nested = playlist().replace('"source":', '"source":"https://x.example/","sour\\u0063e":');
  for (const raw of [playlist().replace('"title":', '"title":"B","title":'), nested]) {
    await assert.rejects(() => SignMultiEd25519(raw, key.privateKey, 'feed', ts), /duplicate/);
    assert.throws(() => JcsTransform(raw), /duplicate/);
    const [ok] = VerifyMultiSignaturesJSON(await signed(raw));
    assert.equal(ok, false);
  }
  // The same name in sibling objects is not a duplicate.
  assert.doesNotThrow(() => JcsTransform('{"a":[{"b":1},{"b":1}],"b":{"b":"b,{\\"b\\":"}}'));
});

test('signing requires an object', async () => {
  for (const raw of ['[]', '"x"', 'null', '1'])
    await assert.rejects(() => SignMultiEd25519(raw, key.privateKey, 'feed', ts), /JSON object/);
});

test('bytes that are not UTF-8 are refused everywhere a document is read', async () => {
  const [head, tail] = playlist().split('"A"');
  const raw = concatBytes(bytesOf(`${head}"`), Uint8Array.of(0xff), bytesOf(`"${tail}`));
  await assert.rejects(() => SignMultiEd25519(raw, key.privateKey, 'feed', ts));
  assert.throws(() => ValidatePlaylist(raw, unsigned));
  assert.throws(() => VerifyMultiSignaturesJSON(raw));
  assert.deepEqual(VerifiedProfileSigners(raw), []);
});

test('a null document is refused, not a crash', () => {
  assert.throws(() => VerifyMultiSignaturesJSON('null'), /signatures/);
  assert.deepEqual(VerifiedProfileSigners('null'), []);
});

test('a deeply nested document is validated without overflowing the stack', () => {
  const deep = `${'['.repeat(20000)}1e400${']'.repeat(20000)}`;
  assert.throws(
    () => ValidatePlaylist(playlist().replace('"A"', `"A","zz":${deep}`), unsigned),
    /validation failed/
  );
});

// A browser answers `redirect: 'manual'` with an opaque response that hides the target.
test('dynamicQuery: behind a hidden redirect the final address is still checked', async () => {
  const answer = (finalURL: string) =>
    client((_url, init) =>
      init.redirect === 'manual'
        ? ({ type: 'opaqueredirect', status: 0 } as Response)
        : ({
            status: 200,
            ok: true,
            redirected: true,
            url: finalURL,
            arrayBuffer: async () => bytesOf('{"items":[]}').slice().buffer,
          } as unknown as Response)
    );
  const allowed = answer('https://93.184.216.35/next');
  await PlaylistItemsFromDynamicQuery(undefined, dq, {}, allowed.client, null);
  assert.deepEqual(
    allowed.calls.map(c => c.init.redirect),
    ['manual', 'follow']
  );
  await assert.rejects(
    () =>
      PlaylistItemsFromDynamicQuery(undefined, dq, {}, answer('https://127.0.0.1/x').client, null),
    /endpoint policy/
  );
});

test('profile updated is read as RFC 3339, leap second included', () => {
  const signer = NewEd25519Signer(key.privateKey);
  const id = '3b1f0a52-6f0e-4a56-9d3c-0d3d6d3a1c11';
  const kid = signer.sign(new Uint8Array(32))[0];
  const accept = (updated: string, now: string) => {
    const profile = {
      profileVersion: '0.1.0',
      updated,
      entity: { id, name: 'A', key: kid },
      signatures: [] as unknown[],
    };
    profile.signatures.push(
      SignProfile({ ...profile, signatures: undefined } as never, signer, 'subject', ts)
    );
    const res = AcceptProfile(JSON.stringify(profile), {
      entryId: id,
      entryKey: kid,
      now: new Date(now),
    });
    return res.accepted ? 'accepted' : res.reason;
  };
  assert.equal(accept('2025-06-30T23:59:60Z', '2026-01-01T00:00:00Z'), 'accepted');
  assert.equal(accept('2025-06-30T23:59:60Z', '2025-06-30T00:00:00Z'), 'updated-in-future');
  assert.equal(accept('2025-06-30 23:59:59Z', '2026-01-01T00:00:00Z'), 'schema');
});

test('ParseDPVersion is SemVer', () => {
  for (const v of ['1.2.0', '1.2.0-rc.1+build.5']) assert.doesNotThrow(() => ParseDPVersion(v), v);
  for (const v of ['1.2.0-', '1.2.0-01', '1.2.0-a b', 'v1.2.0', '1.2.0+'])
    assert.throws(() => ParseDPVersion(v), v);
});

test('an empty chainId is a missing chainId', () => {
  const contract = { chain: 'evm', chainId: '' };
  const item = { provenance: { type: 'onChain', contract } };
  assert.equal(CheckChainIDs({ dpVersion: '1.2.0', items: [item] }).length, 1);
});

test('a seriesId past the exact integer range is refused by every validator and the builder', () => {
  const big = 9007199254740999;
  const contract = { chain: 'evm', address: '0xab', seriesId: big };
  const provenance = { type: 'onChain', contract };
  const item = { source: 'https://example.com/a', provenance };
  const playlist = { dpVersion: '1.2.0', title: 'A', items: [item] };
  assert.throws(() => ValidatePlaylist(playlist, { requireSignatures: false }), /seriesId/);
  assert.throws(() => ValidatePlaylistItem(item), /seriesId/);
  assert.throws(() => ValidateProvenanceBlock(provenance), /seriesId/);
  assert.throws(() => ValidateContract(contract), /seriesId/);
  assert.throws(
    () => new ContractBuilder().chain('evm').address('0xab').seriesId(big).build(),
    /seriesId/
  );
  assert.doesNotThrow(() => ValidateContract({ ...contract, seriesId: String(big) }));
});

test('a shared object is checked at every position it sits in', () => {
  const contract = { chain: 'evm', address: '0xab', seriesId: 9007199254740999 };
  // `dependencies` comes first, so the shared object is met there before it is met as the contract.
  const provenance = { type: 'onChain', dependencies: [contract], contract };
  const item = { source: 'https://example.com/a', provenance };
  assert.throws(() => ValidatePlaylistItem(item), /seriesId/);
  assert.throws(() => ValidateProvenanceBlock(provenance), /seriesId/);
  assert.throws(
    () =>
      ValidatePlaylist(
        { dpVersion: '1.2.0', title: 'A', items: [item] },
        { requireSignatures: false }
      ),
    /seriesId/
  );
});

test('dynamicQuery hydration refuses a `{{` that opens no well-formed span', () => {
  for (const query of ['limit={{{{limit}}}}', 'limit={{limit{x}}', 'a={{', 'a={{b}} {{c'])
    assert.throws(
      () => HydrateDynamicQueryString(query, { limit: '1', b: '1', c: '1' }),
      /unmatched or nested/,
      query
    );
  // A closing `}}` alone is data: GraphQL selections end with it.
  assert.equal(
    HydrateDynamicQueryString('{ a { b }}&n={{limit}}', { limit: '1' }),
    '{ a { b }}&n=1'
  );
});

test('an empty chainId names no network for ContractNetwork and TokenKey', () => {
  const contract = { chain: 'evm', chainId: '', address: '0xab', tokenId: '1' };
  assert.equal(ContractNetwork(contract), undefined);
  assert.equal(TokenKey(contract), undefined);
});
