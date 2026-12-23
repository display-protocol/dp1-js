import { textOf, toRuntimeBytes, utf8Encode, type RuntimeBytes } from '../bytes.js';

// In a `u` regex a surrogate pair is one code point, so only an unpaired half matches.
const loneSurrogate = /\p{Surrogate}/u;

function escapeString(value: string) {
  // RFC 8785 §3.2.2.2: invalid Unicode such as a lone surrogate is an error.
  if (loneSurrogate.test(value)) throw new Error('dp1: lone surrogate in JSON string');
  return JSON.stringify(value);
}

function canonicalize(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return escapeString(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('dp1: non-finite number in JSON');
    return JSON.stringify(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map(key => `${escapeString(key)}:${canonicalize(obj[key])}`)
      .join(',')}}`;
  }
  throw new Error(`dp1: unsupported JSON value type: ${typeof value}`);
}

/**
 * RFC 8785 canonical form of an already parsed JSON value, as UTF-8 bytes. Use this instead of
 * writing the value back to text first: `JSON.stringify` turns a non-finite number (`1e400`
 * parses as `Infinity`) into `null`, which would hide it from the check above.
 */
export function canonicalValueBytes(value: unknown): Uint8Array {
  return utf8Encode(canonicalize(value));
}

/**
 * `JSON.stringify` for a document a caller handed over as an object: a non-finite number throws
 * instead of being written as `null`.
 */
export function stringifyDocument(document: unknown): string {
  return JSON.stringify(document, (_key, value: unknown) => {
    if (typeof value === 'number' && !Number.isFinite(value))
      throw new Error('dp1: non-finite number in JSON');
    return value;
  });
}

/** RFC 8785 canonical form of a JSON document, as UTF-8 bytes. */
export function canonicalBytes(input: Uint8Array | string): Uint8Array {
  return canonicalValueBytes(JSON.parse(textOf(input)));
}

/**
 * RFC 8785 canonical form of a JSON document. Returns a `Buffer` where the runtime has one
 * (Node), a `Uint8Array` elsewhere; the bytes are the same.
 */
export function transform(input: Uint8Array | string): RuntimeBytes {
  return toRuntimeBytes(canonicalBytes(input));
}
