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

// Only meaningful on text `JSON.parse` has accepted: it relies on the syntax being valid.
function assertUniqueNames(text: string) {
  // One entry per open container: the names seen in an object, or `null` for an array.
  const open: Array<Set<string> | null> = [];
  let expectName = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      let end = i + 1;
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      const names = open[open.length - 1];
      if (expectName && names) {
        // Compare the decoded names: `"a"` and `"\u0061"` are the same member.
        const name = JSON.parse(text.slice(i, end + 1)) as string;
        if (names.has(name))
          throw new Error(`dp1: duplicate member name in JSON: ${JSON.stringify(name)}`);
        names.add(name);
        expectName = false;
      }
      i = end;
    } else if (char === '{') {
      open.push(new Set());
      expectName = true;
    } else if (char === '[') open.push(null);
    else if (char === '}' || char === ']') open.pop();
    else if (char === ',') expectName = true;
  }
}

/**
 * Parse a document that is about to be canonicalized. RFC 8785 requires I-JSON input, so a
 * repeated member name is an error: `JSON.parse` keeps the last one, and two readers could then
 * see different values under one signature.
 */
export function parseIJSON(input: Uint8Array | string): unknown {
  const text = textOf(input);
  const value: unknown = JSON.parse(text);
  assertUniqueNames(text);
  return value;
}

/** RFC 8785 canonical form of a JSON document, as UTF-8 bytes. */
export function canonicalBytes(input: Uint8Array | string): Uint8Array {
  return canonicalValueBytes(parseIJSON(input));
}

/**
 * RFC 8785 canonical form of a JSON document. Returns a `Buffer` where the runtime has one
 * (Node), a `Uint8Array` elsewhere; the bytes are the same.
 */
export function transform(input: Uint8Array | string): RuntimeBytes {
  return toRuntimeBytes(canonicalBytes(input));
}
