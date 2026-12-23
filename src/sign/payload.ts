import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, hexEncode, utf8Encode } from '../bytes.js';
import { canonicalValueBytes, parseIJSON } from '../jcs/index.js';

function stripSignatureFields(raw: Uint8Array | string) {
  const value = parseIJSON(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('dp1: document must be a JSON object');
  const obj = value as Record<string, unknown>;
  delete obj.signature;
  delete obj.signatures;
  return obj;
}

export function canonicalPayload(raw: Uint8Array | string): Uint8Array {
  return canonicalValueBytes(stripSignatureFields(raw));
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
