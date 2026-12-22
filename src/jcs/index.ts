import { textOf, toRuntimeBytes, utf8Encode, type RuntimeBytes } from '../bytes.js';

function escapeString(value: string) {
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

/** RFC 8785 canonical form of a JSON document, as UTF-8 bytes. */
export function canonicalBytes(input: Uint8Array | string): Uint8Array {
  return utf8Encode(canonicalize(JSON.parse(textOf(input))));
}

/**
 * RFC 8785 canonical form of a JSON document. Returns a `Buffer` where the runtime has one
 * (Node), a `Uint8Array` elsewhere; the bytes are the same.
 */
export function transform(input: Uint8Array | string): RuntimeBytes {
  return toRuntimeBytes(canonicalBytes(input));
}
