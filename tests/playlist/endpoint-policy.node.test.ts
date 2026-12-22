// The part of the endpoint policy that needs Node: resolving a host name and refusing it when
// it points at a non-public address.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { PlaylistItemsFromDynamicQuery, ProfileHTTPSJSONV1 } from '../../src/playlist/index.js';
import { nodeBuiltin, nodeBuiltinAsync } from '../../src/runtime.js';

test('Node hands over its resolver', async () => {
  // The synchronous hand-over needs process.getBuiltinModule, which Node 22.0–22.2 lacks.
  if (typeof process.getBuiltinModule === 'function')
    assert.equal(typeof nodeBuiltin<{ lookup: unknown }>('node:dns/promises')?.lookup, 'function');
  assert.equal(
    typeof (await nodeBuiltinAsync<{ lookup: unknown }>('node:dns/promises'))?.lookup,
    'function'
  );
  assert.equal(nodeBuiltin('node:no-such-module'), undefined);
  assert.equal(await nodeBuiltinAsync('node:no-such-module'), undefined);
});

test('a host name that resolves to a loopback address is refused before any request', async () => {
  let fetched = 0;
  await assert.rejects(
    () =>
      PlaylistItemsFromDynamicQuery(
        undefined,
        {
          profile: ProfileHTTPSJSONV1,
          endpoint: 'https://localhost/x',
          responseMapping: { itemsPath: 'items' },
        },
        {},
        {
          fetch: (async () => {
            fetched++;
            return new Response('{"items":[]}');
          }) as typeof fetch,
        },
        null
      ),
    /dynamicQuery: endpoint policy: host resolves to non-public address/
  );
  assert.equal(fetched, 0);
});

test('without process.getBuiltinModule (Node 22.0–22.2) the resolver is still found', async () => {
  const proc = process as { getBuiltinModule?: unknown };
  const original = proc.getBuiltinModule;
  proc.getBuiltinModule = undefined;
  try {
    assert.equal(nodeBuiltin('node:dns/promises'), undefined);
    const dns = await nodeBuiltinAsync<{ lookup: unknown }>('node:dns/promises');
    assert.equal(typeof dns?.lookup, 'function');
  } finally {
    proc.getBuiltinModule = original;
  }
});
