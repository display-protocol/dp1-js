// The dynamic-query path on every runtime, with `fetch` injected: no HTTP server, no resolver.
// The HTTP-server cases live in `dynamicquery.node.test.ts`.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  PlaylistItemsFromDynamicQuery,
  ResolveDynamicQuery,
  ProfileGraphQLV1,
  ProfileHTTPSJSONV1,
  ErrDynamicQueryEndpointPolicy,
  ErrDynamicQueryItemInvalid,
} from '../../src/playlist/index.js';
import { nodeBuiltinAsync } from '../../src/runtime.js';

type Call = { url: string; init?: RequestInit };

function stubFetch(body: unknown, calls: Call[] = []) {
  return {
    calls,
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch,
  };
}

// A literal public address: the endpoint policy passes without resolving anything.
const endpoint = 'https://93.184.216.34/items';

test('https-json-v1: fetches, maps and validates items from the response bytes', async () => {
  const client = stubFetch({
    data: {
      rows: [
        { _id: '385f79b6-a45f-4c1c-8080-e93a192adccc', title: 'Mapped é', source: 'https://m' },
        { title: 'no source' },
      ],
    },
  });
  const errors: Array<[string, number]> = [];
  const items = await PlaylistItemsFromDynamicQuery(
    undefined,
    {
      profile: ProfileHTTPSJSONV1,
      endpoint,
      query: 'a={{a}}',
      responseMapping: { itemsPath: 'data.rows', itemMap: { id: '_id' } },
    },
    { a: '1' },
    client,
    { onInvalidItem: (error, index) => errors.push([error.message, index]) }
  );
  assert.deepEqual(items, [
    { id: '385f79b6-a45f-4c1c-8080-e93a192adccc', title: 'Mapped é', source: 'https://m' },
  ]);
  assert.equal(client.calls[0].url, `${endpoint}?a=1`);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1], 1);
  assert.ok(errors[0][0].startsWith(ErrDynamicQueryItemInvalid.message));
});

test('graphql-v1: posts the query and appends the items to the static ones', async () => {
  const client = stubFetch({ data: { works: [{ title: 'Dyn', source: 'https://d' }] } });
  const out = await ResolveDynamicQuery(
    {
      dpVersion: '1.1.0',
      title: 'x',
      items: [{ source: 'https://static.example/a' }],
      dynamicQuery: {
        profile: ProfileGraphQLV1,
        endpoint,
        query: '{ works { title source } }',
        responseMapping: { itemsPath: 'data.works' },
      },
    },
    undefined,
    {},
    client,
    null
  );
  assert.deepEqual(out.items, [
    { source: 'https://static.example/a' },
    { title: 'Dyn', source: 'https://d' },
  ]);
  assert.equal(client.calls[0].init?.method, 'POST');
  assert.equal(client.calls[0].init?.body, JSON.stringify({ query: '{ works { title source } }' }));
});

test('endpoint policy: literal non-public addresses are refused on every runtime', async () => {
  const refused = [
    'https://127.0.0.1/x',
    'https://10.1.2.3/x',
    'https://192.168.0.1/x',
    'https://172.16.0.1/x',
    'https://169.254.169.254/x',
    'https://0.0.0.0/x',
    'https://0x7f.1/x', // the URL parser rewrites this to 127.0.0.1
    'https://2130706433/x', // and this
    'https://[::1]/x',
    'https://[::]/x',
    'https://[fe81::1]/x',
    'https://[fd00::1]/x',
    'https://[::ffff:127.0.0.1]/x',
    'https://[::ffff:10.0.0.1]/x',
  ];
  for (const url of refused) {
    const client = stubFetch({ items: [] });
    await assert.rejects(
      () =>
        PlaylistItemsFromDynamicQuery(
          undefined,
          { profile: ProfileHTTPSJSONV1, endpoint: url, responseMapping: { itemsPath: 'items' } },
          {},
          client,
          null
        ),
      (err: unknown) =>
        err instanceof Error && err.message.startsWith(ErrDynamicQueryEndpointPolicy.message),
      url
    );
    assert.equal(client.calls.length, 0, url);
  }
  for (const url of ['https://93.184.216.34/x', 'https://[2606:2800:220:1::1]/x']) {
    const client = stubFetch({ items: [] });
    await PlaylistItemsFromDynamicQuery(
      undefined,
      { profile: ProfileHTTPSJSONV1, endpoint: url, responseMapping: { itemsPath: 'items' } },
      {},
      client,
      null
    );
    assert.equal(client.calls.length, 1, url);
  }
});

test('endpoint policy: scheme, user info and fragment are refused on every runtime', async () => {
  for (const url of [
    'http://93.184.216.34/x',
    'ftp://93.184.216.34/x',
    'https://user:pw@93.184.216.34/x',
    'https://93.184.216.34/x#frag',
  ]) {
    await assert.rejects(
      () =>
        PlaylistItemsFromDynamicQuery(
          undefined,
          { profile: ProfileHTTPSJSONV1, endpoint: url, responseMapping: { itemsPath: 'items' } },
          {},
          stubFetch({ items: [] }),
          null
        ),
      (err: unknown) =>
        err instanceof Error && err.message.startsWith(ErrDynamicQueryEndpointPolicy.message),
      url
    );
  }
});

// Asked the way `validateDNSHostProduction` asks, so the gate follows what the code would do.
const hasResolver = !!(await nodeBuiltinAsync('node:dns/promises'));

// Only a runtime with a system resolver can check where a name points. Without one the
// request goes ahead under the platform's own network rules.
test.skipIf(hasResolver)(
  'endpoint policy: a host name is fetched where the runtime has no resolver',
  async () => {
    const client = stubFetch({ items: [{ source: 'https://a' }] });
    const items = await PlaylistItemsFromDynamicQuery(
      undefined,
      {
        profile: ProfileHTTPSJSONV1,
        endpoint: 'https://indexer.example/x',
        responseMapping: { itemsPath: 'items' },
      },
      {},
      client,
      null
    );
    assert.deepEqual(items, [{ source: 'https://a' }]);
  }
);
