import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bytesOf, utf8Decode } from '../support/bytes.js';
import { JcsTransform } from '../../src/index.js';

test('Transform_ObjectKeyOrder', () => {
  const out = utf8Decode(JcsTransform(bytesOf('{"b":1,"a":2}')));
  assert.equal(out, '{"a":2,"b":1}');
});

test('Transform_okCases', () => {
  const cases = [
    ['empty_object', '{}', '{}'],
    ['empty_array', '[]', '[]'],
    ['array_preserves_order', '[3,1,2]', '[3,1,2]'],
    ['lexicographic_keys', '{"z":1,"aa":2}', '{"aa":2,"z":1}'],
    ['nested_sorts_keys', '{"outer":{"b":1,"a":2}}', '{"outer":{"a":2,"b":1}}'],
    ['null_in_object', '{"v":null}', '{"v":null}'],
    ['true_in_object', '{"v":true}', '{"v":true}'],
    ['false_in_object', '{"v":false}', '{"v":false}'],
    ['string', '"hello"', '"hello"'],
    ['string_unicode', '"\\u0041"', '"A"'],
    ['object_with_null', '{"x":null}', '{"x":null}'],
    ['integer', '{"n":42}', '{"n":42}'],
    [
      'mixed_types',
      '{"arr":[1,"two",true,null],"obj":{"z":0}}',
      '{"arr":[1,"two",true,null],"obj":{"z":0}}',
    ],
  ] as const;
  for (const [, input, want] of cases) {
    const out = utf8Decode(JcsTransform(bytesOf(input)));
    assert.equal(out, want);
  }
});

test('Transform_invalidJSON', () => {
  for (const input of ['{"a":', 'undefined', '{"a":1,}']) {
    assert.throws(() => JcsTransform(bytesOf(input)));
  }
});

test('Transform_idempotent', () => {
  const inBuf = bytesOf('{"b":[{"y":2,"x":1}],"a":0}');
  const first = JcsTransform(inBuf);
  const second = JcsTransform(first);
  assert.equal(utf8Decode(first), utf8Decode(second));
});

test('Transform_whitespace_stripped', () => {
  const out = utf8Decode(JcsTransform(bytesOf('{\n  "b" : 2 ,\n  "a" : 1\n}')));
  assert.equal(out, '{"a":1,"b":2}');
});

test('Transform_deepNesting', () => {
  let inText = '{"k":';
  inText += '{"k":'.repeat(49);
  inText += '0';
  inText += '}'.repeat(50);
  const out = JcsTransform(bytesOf(inText));
  const out2 = JcsTransform(out);
  assert.equal(utf8Decode(out), utf8Decode(out2));
});
