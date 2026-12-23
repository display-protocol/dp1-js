/**
 * Byte and text helpers that run on every JavaScript runtime the package supports: Node, web
 * browsers and Cloudflare Workers. Nothing in `src/` may reach for `Buffer` or a `node:` module
 * directly (ESLint enforces it); it goes through here instead.
 *
 * `hexDecode` and `base64Decode` reproduce what `Buffer` did before this module existed,
 * including its leniency; key containers are read with them. A signature value is not: it goes
 * through `base64urlDecodeStrict`.
 */

/**
 * The byte type the package hands back. Where the runtime has a global `Buffer` — Node, and
 * Workers under `nodejs_compat` — it is a `Buffer`, exactly as before the package became
 * runtime-neutral, so existing callers keep `.toString('hex')` and friends. Anywhere else it is
 * a plain `Uint8Array`. The type resolves the same way from the consumer's own typings: with
 * `@types/node` loaded it is `Buffer`, without it `Uint8Array`.
 */
export type RuntimeBytes = typeof globalThis extends { Buffer: { prototype: infer B } }
  ? B
  : Uint8Array;

type BufferConstructorLike = {
  from(buffer: ArrayBufferLike, byteOffset: number, length: number): Uint8Array;
};

/** Return `bytes` as the runtime's own byte type (see {@link RuntimeBytes}), without copying. */
export function toRuntimeBytes(bytes: Uint8Array): RuntimeBytes {
  const ctor = (globalThis as { Buffer?: BufferConstructorLike }).Buffer;
  if (!ctor || typeof ctor.from !== 'function') return bytes as RuntimeBytes;
  return ctor.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as RuntimeBytes;
}

export function isBytes(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array;
}

const encoder = new TextEncoder();
// `ignoreBOM: true` keeps a leading U+FEFF in the output, as `Buffer#toString('utf8')` does, so
// a document that starts with a byte-order mark is still refused by `JSON.parse`.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

export function utf8Encode(text: string): Uint8Array {
  return encoder.encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

// JSON text exchanged as bytes is UTF-8 (RFC 8259 §8.1). `fatal` refuses anything else: replacing
// a bad byte with U+FFFD would sign and verify a value the document does not contain.
const documentDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * The text of a raw JSON document handed in as bytes or as a string.
 *
 * @throws when the bytes are not valid UTF-8.
 */
export function textOf(raw: Uint8Array | string): string {
  return isBytes(raw) ? documentDecoder.decode(raw) : String(raw);
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const hexDigits = '0123456789abcdef';

export function hexEncode(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += hexDigits[byte >> 4] + hexDigits[byte & 0x0f];
  return out;
}

function hexValue(code: number): number {
  if (code >= 48 && code <= 57) return code - 48; // 0-9
  if (code >= 97 && code <= 102) return code - 87; // a-f
  if (code >= 65 && code <= 70) return code - 55; // A-F
  return -1;
}

/**
 * Decode hex as `Buffer.from(text, 'hex')` does: whole byte pairs up to the first character that
 * is not a hex digit; a trailing odd digit is dropped.
 */
export function hexDecode(text: string): Uint8Array {
  const out = new Uint8Array(text.length >> 1);
  let length = 0;
  for (let i = 0; i + 1 < text.length; i += 2) {
    const high = hexValue(text.charCodeAt(i));
    const low = hexValue(text.charCodeAt(i + 1));
    if (high < 0 || low < 0) break;
    out[length++] = (high << 4) | low;
  }
  return out.subarray(0, length);
}

const base64urlAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Unpadded base64url, as `Buffer#toString('base64url')` writes it. */
export function base64urlEncode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      base64urlAlphabet[n >> 18] +
      base64urlAlphabet[(n >> 12) & 63] +
      base64urlAlphabet[(n >> 6) & 63] +
      base64urlAlphabet[n & 63];
  }
  if (i + 1 === bytes.length) {
    const n = bytes[i] << 16;
    out += base64urlAlphabet[n >> 18] + base64urlAlphabet[(n >> 12) & 63];
  } else if (i + 2 === bytes.length) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      base64urlAlphabet[n >> 18] +
      base64urlAlphabet[(n >> 12) & 63] +
      base64urlAlphabet[(n >> 6) & 63];
  }
  return out;
}

function base64Value(code: number): number {
  if (code >= 65 && code <= 90) return code - 65; // A-Z
  if (code >= 97 && code <= 122) return code - 71; // a-z
  if (code >= 48 && code <= 57) return code + 4; // 0-9
  if (code === 43 || code === 45) return 62; // + -
  if (code === 47 || code === 95) return 63; // / _
  return -1;
}

/**
 * Decode base64 or base64url as `Buffer.from(text, 'base64')` / `'base64url'` does: both
 * alphabets are accepted in one input, characters outside them are skipped, padding is optional,
 * and decoding stops at the first `=`.
 */
export function base64Decode(text: string): Uint8Array {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let length = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 61) break; // =
    const value = base64Value(code);
    if (value < 0) continue;
    acc = ((acc << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[length++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, length);
}

/**
 * Decode unpadded base64url and nothing else, the form DP-1 §7.1.1 gives `sig`. Returns
 * `undefined` for padding, the `+` `/` alphabet, whitespace, any other character, a length no
 * byte string encodes to, or a value that is not a string.
 */
export function base64urlDecodeStrict(text: unknown): Uint8Array | undefined {
  if (typeof text !== 'string' || text.length % 4 === 1 || !/^[A-Za-z0-9_-]*$/.test(text))
    return undefined;
  return base64Decode(text);
}

type WebCryptoLike = { getRandomValues<T extends ArrayBufferView>(array: T): T };

/** `length` bytes from the runtime's CSPRNG (Web Crypto, a global on every supported runtime). */
export function randomBytes(length: number): Uint8Array {
  const webCrypto = (globalThis as { crypto?: WebCryptoLike }).crypto;
  if (!webCrypto || typeof webCrypto.getRandomValues !== 'function')
    throw new Error('dp1: this runtime has no crypto.getRandomValues');
  return webCrypto.getRandomValues(new Uint8Array(length));
}
