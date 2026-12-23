/**
 * Ed25519 for every runtime: key decoding, signing and verification with no `node:crypto`.
 *
 * Signing is RFC 8032 and deterministic, so the bytes are the ones OpenSSL produced for the
 * same key and message. Verification is written out here rather than delegated to
 * `@noble/curves`' own `verify`, because that one accepts signatures OpenSSL (and Go's
 * `crypto/ed25519`, which dp1-go uses) refuse: it checks the cofactored equation, so a signature
 * with a small-order component passes there and fails everywhere else. A document must get the
 * same verdict from every DP-1 SDK on every runtime, so this module checks what they check:
 * `S < L`, then `[S]B − [k]A` re-encoded and compared byte for byte with `R`.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { base64Decode, bytesEqual, concatBytes, hexDecode, isBytes, utf8Decode } from '../bytes.js';
import { nodeBuiltin } from '../runtime.js';

/** A Node `KeyObject`, or anything else that can export itself as DER. */
export type KeyObjectLike = {
  type?: string;
  asymmetricKeyType?: string;
  // Node's `KeyObject#export` is overloaded; any callable `export` is accepted and checked at use.
  export: (...args: never[]) => unknown;
};

/** The `{ key, format, type }` form Node's `createPrivateKey` / `createPublicKey` take. */
export type KeyDescriptorLike = {
  key: unknown;
  format?: string;
  type?: string;
  passphrase?: unknown;
  encoding?: string;
};

/**
 * An Ed25519 private key: PKCS#8 DER as bytes, or as a hex or base64 string; a `KeyObject`; or a
 * `{ key, format, type }` descriptor (`der`, `pem` or `jwk`). On Node, any other container
 * `crypto.createPrivateKey` reads — an encrypted PEM with its `passphrase`, a `CryptoKey` — is
 * still accepted.
 */
export type Ed25519PrivateKeyInput =
  | string
  | Uint8Array
  | KeyObjectLike
  | KeyDescriptorLike
  | { type?: string }
  | null
  | undefined;

/**
 * An Ed25519 public key: SPKI DER bytes, a PEM string (or its bytes), a `KeyObject`, or a `{ key, format, type }`
 * descriptor (`der`, `pem` or `jwk`). A private key in any of those forms stands for its public
 * key. On Node, any other container `crypto.createPublicKey` reads is still accepted.
 */
export type Ed25519PublicKeyInput = string | Uint8Array | KeyObjectLike | KeyDescriptorLike;

type NodeCryptoLike = {
  createPrivateKey(key: unknown): KeyObjectLike;
  createPublicKey(key: unknown): KeyObjectLike;
  KeyObject?: { from?: (key: unknown) => KeyObjectLike };
};

const Point = ed25519.Point;
const groupOrder = Point.Fn.ORDER;

// PKCS#8 v1 and SubjectPublicKeyInfo for id-Ed25519 (RFC 8410): a fixed header, then the 32-byte
// seed or public key.
const pkcs8Header = hexDecode('302e020100300506032b657004220420');
const spkiHeader = hexDecode('302a300506032b6570032100');
const pemBlock = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/;

function hasPrefix(bytes: Uint8Array, prefix: Uint8Array) {
  return bytes.length >= prefix.length && bytesEqual(bytes.subarray(0, prefix.length), prefix);
}

function seedFromPkcs8(der: Uint8Array): Uint8Array | undefined {
  if (der.length !== pkcs8Header.length + 32 || !hasPrefix(der, pkcs8Header)) return undefined;
  return Uint8Array.from(der.subarray(pkcs8Header.length));
}

function publicKeyFromSpki(der: Uint8Array): Uint8Array | undefined {
  if (der.length !== spkiHeader.length + 32 || !hasPrefix(der, spkiHeader)) return undefined;
  return Uint8Array.from(der.subarray(spkiHeader.length));
}

function isKeyObjectLike(value: unknown): value is KeyObjectLike {
  return (
    !!value && typeof value === 'object' && typeof (value as KeyObjectLike).export === 'function'
  );
}

function isDescriptor(value: unknown): value is KeyDescriptorLike {
  return !!value && typeof value === 'object' && 'key' in value;
}

function exportDer(key: KeyObjectLike, type: 'pkcs8' | 'spki'): Uint8Array {
  if (key.asymmetricKeyType !== undefined && key.asymmetricKeyType !== 'ed25519')
    throw new Error(`dp1: expected an ed25519 key, got ${key.asymmetricKeyType}`);
  const der = (key.export as (options: { format: 'der'; type: string }) => unknown)({
    format: 'der',
    type,
  });
  if (!isBytes(der)) throw new Error('dp1: key did not export as DER bytes');
  return der;
}

function decodePem(text: string): { label: string; der: Uint8Array } | undefined {
  const match = pemBlock.exec(text);
  return match ? { label: match[1], der: base64Decode(match[2]) } : undefined;
}

type JwkLike = { kty?: unknown; crv?: unknown; d?: unknown; x?: unknown };

function jwkField(jwk: unknown, field: 'd' | 'x'): Uint8Array | undefined {
  if (!jwk || typeof jwk !== 'object') return undefined;
  const { kty, crv, [field]: value } = jwk as JwkLike;
  if (kty !== 'OKP' || crv !== 'Ed25519' || typeof value !== 'string') return undefined;
  const bytes = base64Decode(value);
  return bytes.length === 32 ? bytes : undefined;
}

/** Today's string rule for private keys: hex (optionally `0x`), else base64, of PKCS#8 DER. */
function privateKeyStringBytes(value: string) {
  const trimmed = value.trim();
  if (/^(0x)?[0-9a-fA-F]+$/.test(trimmed)) return hexDecode(trimmed.replace(/^0x/, ''));
  if (/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) return base64Decode(trimmed);
  throw new Error('invalid private key encoding');
}

/** The seed of a private key in a container this module reads itself; `undefined` otherwise. */
function portableSeed(key: unknown): Uint8Array | undefined {
  if (isBytes(key)) {
    // Bare bytes are PKCS#8 DER, or the text of an unencrypted PEM (Node read both).
    const fromDer = seedFromPkcs8(key);
    if (fromDer) return fromDer;
    const pem = decodePem(utf8Decode(key));
    return pem?.label === 'PRIVATE KEY' ? seedFromPkcs8(pem.der) : undefined;
  }
  if (isKeyObjectLike(key)) {
    if (key.type !== undefined && key.type !== 'private')
      throw new Error(`dp1: expected a private key, got a ${key.type} key`);
    return seedFromPkcs8(exportDer(key, 'pkcs8'));
  }
  if (!isDescriptor(key) || key.passphrase !== undefined) return undefined;
  if (isKeyObjectLike(key.key)) return portableSeed(key.key);
  if (key.format === 'jwk') return jwkField(key.key, 'd');
  if (key.format === 'der') return isBytes(key.key) ? seedFromPkcs8(key.key) : undefined;
  if (key.format !== undefined && key.format !== 'pem') return undefined;
  const text = isBytes(key.key) ? utf8Decode(key.key) : key.key;
  const pem = typeof text === 'string' ? decodePem(text) : undefined;
  return pem?.label === 'PRIVATE KEY' ? seedFromPkcs8(pem.der) : undefined;
}

function isCryptoKeyLike(key: unknown) {
  return !!key && typeof key === 'object' && 'algorithm' in key && 'extractable' in key;
}

/**
 * Hand a key this module cannot read to Node, when this runtime is Node, and get a `KeyObject`
 * back. Keeps every container `node:crypto` accepted working for the callers who had one.
 */
function nodeKeyObject(key: unknown, kind: 'private' | 'public'): KeyObjectLike {
  const nodeCrypto = nodeBuiltin<NodeCryptoLike>('node:crypto');
  if (!nodeCrypto)
    throw new Error(
      `dp1: unsupported ed25519 ${kind} key format; pass PKCS#8/SPKI DER, an unencrypted PEM, a JWK descriptor or a KeyObject`
    );
  if (isCryptoKeyLike(key) && typeof nodeCrypto.KeyObject?.from === 'function')
    return nodeCrypto.KeyObject.from(key);
  const create = (input: unknown) =>
    kind === 'private' ? nodeCrypto.createPrivateKey(input) : nodeCrypto.createPublicKey(input);
  if (isBytes(key)) {
    // Node reads bare bytes as PEM. Bytes that are DER — a PKCS#8 that carries its public key
    // (RFC 5958 v2), say, which the fixed-header reader above does not take — need the hint.
    // A private key stands for its public key, so a public key is tried as both.
    for (const type of kind === 'private' ? ['pkcs8'] : ['spki', 'pkcs8']) {
      try {
        return create({ key, format: 'der', type });
      } catch {
        // not DER of this type: try the next reading
      }
    }
  }
  return create(key);
}

/** Decode an Ed25519 private key to its 32-byte seed. Throws on anything that is not one. */
export function ed25519Seed(key: Ed25519PrivateKeyInput): Uint8Array {
  if (key === null || key === undefined) throw new Error('dp1: ed25519 private key is required');
  const input: unknown = typeof key === 'string' ? privateKeyStringBytes(key) : key;
  const seed =
    portableSeed(input) ?? seedFromPkcs8(exportDer(nodeKeyObject(input, 'private'), 'pkcs8'));
  if (!seed) throw new Error('dp1: not an ed25519 PKCS#8 private key');
  return seed;
}

function portablePublicKey(key: unknown): Uint8Array | undefined {
  if (typeof key === 'string' || isBytes(key)) {
    if (isBytes(key)) {
      const raw = publicKeyFromSpki(key) ?? publicKeyOfSeed(seedFromPkcs8(key));
      if (raw) return raw;
    }
    const pem = decodePem(typeof key === 'string' ? key : utf8Decode(key));
    if (pem?.label === 'PUBLIC KEY') return publicKeyFromSpki(pem.der);
    if (pem?.label === 'PRIVATE KEY') return publicKeyOfSeed(seedFromPkcs8(pem.der));
    return undefined;
  }
  if (isKeyObjectLike(key)) {
    if (key.type === 'private') return publicKeyOfSeed(seedFromPkcs8(exportDer(key, 'pkcs8')));
    return publicKeyFromSpki(exportDer(key, 'spki'));
  }
  if (!isDescriptor(key) || key.passphrase !== undefined) return undefined;
  if (isKeyObjectLike(key.key)) return portablePublicKey(key.key);
  if (key.format === 'jwk')
    return jwkField(key.key, 'x') ?? publicKeyOfSeed(jwkField(key.key, 'd'));
  if (key.format === 'der') {
    if (!isBytes(key.key)) return undefined;
    return key.type === 'pkcs8'
      ? publicKeyOfSeed(seedFromPkcs8(key.key))
      : publicKeyFromSpki(key.key);
  }
  if (key.format !== undefined && key.format !== 'pem') return undefined;
  return typeof key.key === 'string' || isBytes(key.key) ? portablePublicKey(key.key) : undefined;
}

function publicKeyOfSeed(seed: Uint8Array | undefined) {
  return seed ? ed25519.getPublicKey(seed) : undefined;
}

/** Decode an Ed25519 public key to its 32 raw bytes. Throws on anything that is not one. */
export function ed25519PublicKeyBytes(key: Ed25519PublicKeyInput): Uint8Array {
  if (key === null || key === undefined) throw new Error('dp1: ed25519 public key is required');
  const portable = portablePublicKey(key);
  if (portable) return portable;
  const keyObject = nodeKeyObject(key, 'public');
  const viaNode =
    keyObject.type === 'private'
      ? publicKeyOfSeed(seedFromPkcs8(exportDer(keyObject, 'pkcs8')))
      : publicKeyFromSpki(exportDer(keyObject, 'spki'));
  if (!viaNode) throw new Error('dp1: not an ed25519 public key');
  return viaNode;
}

export function ed25519PublicKeyFromSeed(seed: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(seed);
}

/** RFC 8032 Ed25519 signature (64 bytes) of `message` under the key with this seed. */
export function ed25519Sign(message: Uint8Array, seed: Uint8Array): Uint8Array {
  return ed25519.sign(message, seed);
}

function littleEndianToBigInt(bytes: Uint8Array) {
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[i]);
  return value;
}

/**
 * Verify an Ed25519 signature the way OpenSSL and Go do (see the module comment). Returns
 * `false` for any malformed input rather than throwing.
 */
export function ed25519Verify(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array
): boolean {
  if (signature.length !== 64 || publicKey.length !== 32) return false;
  const r = signature.subarray(0, 32);
  const s = littleEndianToBigInt(signature.subarray(32));
  if (s >= groupOrder) return false;
  try {
    // `zip215: true` here only selects the permissive point decoding OpenSSL and Go also use for
    // the public key; the equation below is the strict, cofactorless one.
    const a = Point.fromBytes(publicKey, true);
    const k = littleEndianToBigInt(sha512(concatBytes(r, publicKey, message))) % groupOrder;
    const expectedR = Point.BASE.multiplyUnsafe(s).subtract(a.multiplyUnsafe(k));
    return bytesEqual(expectedR.toBytes(), r);
  } catch {
    return false;
  }
}
