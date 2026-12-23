import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, hexEncode, textOf, utf8Encode } from '../bytes.js';
import { canonicalBytes } from '../jcs/index.js';

function stripSignatureFields(raw: Uint8Array | string) {
  const obj = JSON.parse(textOf(raw));
  delete obj.signature;
  delete obj.signatures;
  return JSON.stringify(obj);
}

export function canonicalPayload(raw: Uint8Array | string): Uint8Array {
  return canonicalBytes(stripSignatureFields(raw));
}

const lineFeed = utf8Encode('\n');

export function signingMessage(raw: Uint8Array | string): Uint8Array {
  return concatBytes(canonicalPayload(raw), lineFeed);
}

export function signingDigest(raw: Uint8Array | string): Uint8Array {
  return sha256(signingMessage(raw));
}

export function payloadHashString(raw: Uint8Array | string) {
  return `sha256:${hexEncode(signingDigest(raw))}`;
}

export function verifyPayloadHash(raw: Uint8Array | string, wantHash: string) {
  const got = payloadHashString(raw);
  if (got !== wantHash) throw new Error('payload_hash does not match canonical document digest');
}
