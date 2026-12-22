import { toRuntimeBytes, utf8Encode, type RuntimeBytes } from '../../src/bytes.js';

export {
  base64Decode,
  base64urlEncode,
  concatBytes,
  hexDecode,
  hexEncode,
  utf8Decode,
} from '../../src/bytes.js';

/**
 * A raw document as the runtime's own byte type: a `Buffer` on Node — what callers there pass,
 * and what these tests passed before they ran anywhere else — and a `Uint8Array` in a browser.
 */
export function bytesOf(input: string | Uint8Array): RuntimeBytes {
  return toRuntimeBytes(typeof input === 'string' ? utf8Encode(input) : input);
}

/** `length` bytes all set to `fill`, as the runtime's own byte type. */
export function filled(length: number, fill = 0): RuntimeBytes {
  return toRuntimeBytes(new Uint8Array(length).fill(fill));
}
