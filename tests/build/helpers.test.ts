import { test } from 'vitest';
import assert from 'node:assert/strict';
import { generateId, resolve, slugify } from '../../src/build/helpers.js';

test('slugify produces kebab-case', () => {
  assert.equal(slugify('Hello, World!'), 'hello-world');
  assert.equal(slugify('  multiple   spaces  '), 'multiple-spaces');
  assert.throws(() => slugify('---'), /empty slug/i);
});

test('resolve unwraps builders', () => {
  const x = resolve({ build: () => ({ a: 1 }) });
  assert.deepEqual(x, { a: 1 });
  assert.equal(resolve(123), 123);
});

test('generateId returns distinct version-4 UUIDs', () => {
  const ids = new Set(Array.from({ length: 200 }, generateId));
  assert.equal(ids.size, 200);
  for (const id of ids)
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
