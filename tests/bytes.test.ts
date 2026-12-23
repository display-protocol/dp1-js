import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  base64Decode,
  base64urlEncode,
  concatBytes,
  hexDecode,
  hexEncode,
  isBytes,
  randomBytes,
  textOf,
  toRuntimeBytes,
  utf8Decode,
  utf8Encode,
} from '../src/bytes.js';

const list = (bytes: Uint8Array) => Array.from(bytes);

test('utf8 round-trips, and keeps a byte-order mark as Buffer#toString does', () => {
  assert.deepEqual(list(utf8Encode('aé€😀')), [97, 195, 169, 226, 130, 172, 240, 159, 152, 128]);
  assert.equal(utf8Decode(utf8Encode('aé€😀')), 'aé€😀');
  const withBom = Uint8Array.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]);
  assert.equal(utf8Decode(withBom), '\ufeff{}');
  assert.throws(() => JSON.parse(textOf(withBom)));
  assert.equal(utf8Decode(Uint8Array.from([0xff, 0x41])), '\ufffdA');
});

test('textOf reads bytes as UTF-8 and passes strings through', () => {
  assert.equal(textOf(utf8Encode('{"a":1}')), '{"a":1}');
  assert.equal(textOf('{"a":1}'), '{"a":1}');
});

test('hex encodes lowercase and decodes leniently, as Buffer does', () => {
  assert.equal(hexEncode(Uint8Array.from([0, 1, 0xab, 0xff])), '0001abff');
  assert.deepEqual(list(hexDecode('0001ABff')), [0, 1, 0xab, 0xff]);
  assert.deepEqual(list(hexDecode('abc')), [0xab]); // odd trailing digit dropped
  assert.deepEqual(list(hexDecode('abzz12')), [0xab]); // stops at the first non-hex pair
  assert.deepEqual(list(hexDecode('')), []);
});

test('base64url encodes unpadded', () => {
  assert.equal(base64urlEncode(new Uint8Array(0)), '');
  assert.equal(base64urlEncode(utf8Encode('f')), 'Zg');
  assert.equal(base64urlEncode(utf8Encode('fo')), 'Zm8');
  assert.equal(base64urlEncode(utf8Encode('foo')), 'Zm9v');
  assert.equal(base64urlEncode(Uint8Array.from([0xfb, 0xff, 0xfe])), '-__-');
});

test('base64 decodes both alphabets, with or without padding, skipping stray characters', () => {
  assert.equal(utf8Decode(base64Decode('Zm9vYg==')), 'foob');
  assert.equal(utf8Decode(base64Decode('Zm9vYg')), 'foob');
  assert.deepEqual(list(base64Decode('-__-')), [0xfb, 0xff, 0xfe]);
  assert.deepEqual(list(base64Decode('+//+')), [0xfb, 0xff, 0xfe]);
  assert.equal(utf8Decode(base64Decode('Zm 9v\nYm\tFy')), 'foobar');
  assert.equal(utf8Decode(base64Decode('Zm9v*Ym.Fy')), 'foobar');
  assert.deepEqual(list(base64Decode('Z')), []);
  assert.deepEqual(list(base64Decode('')), []);
});

test('concatBytes, isBytes and randomBytes', () => {
  assert.deepEqual(
    list(concatBytes(Uint8Array.from([1]), new Uint8Array(0), Uint8Array.from([2, 3]))),
    [1, 2, 3]
  );
  assert.equal(isBytes(new Uint8Array(1)), true);
  assert.equal(isBytes('a'), false);
  assert.equal(isBytes([1]), false);
  const a = randomBytes(32);
  assert.equal(a.length, 32);
  assert.notEqual(hexEncode(a), hexEncode(randomBytes(32)));
});

test('toRuntimeBytes keeps the bytes and never hands back less than a Uint8Array', () => {
  const view = Uint8Array.from([9, 1, 2, 3, 9]).subarray(1, 4);
  const out = toRuntimeBytes(view);
  assert.ok(out instanceof Uint8Array);
  assert.deepEqual(list(out), [1, 2, 3]);
  const hasBuffer = typeof (globalThis as { Buffer?: unknown }).Buffer === 'function';
  assert.equal(out.constructor.name, hasBuffer ? 'Buffer' : 'Uint8Array');
});
