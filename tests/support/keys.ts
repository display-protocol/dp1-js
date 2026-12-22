import { ed25519 } from '@noble/curves/ed25519.js';
import { concatBytes, hexDecode, randomBytes } from '../../src/bytes.js';

const pkcs8Header = hexDecode('302e020100300506032b657004220420');
const spkiHeader = hexDecode('302a300506032b6570032100');

/** PKCS#8 DER of the Ed25519 private key with this 32-byte seed. */
export function ed25519Pkcs8(seed: Uint8Array): Uint8Array {
  return concatBytes(pkcs8Header, seed);
}

/** SubjectPublicKeyInfo DER of a raw 32-byte Ed25519 public key. */
export function ed25519Spki(publicKey: Uint8Array): Uint8Array {
  return concatBytes(spkiHeader, publicKey);
}

/**
 * A fresh Ed25519 key pair in forms every runtime accepts: the private key as PKCS#8 DER, the
 * public key as a `{ key, format, type }` DER descriptor. Node-only containers (`KeyObject`,
 * encrypted PEM) are covered by `tests/sign/keys.node.test.ts`.
 */
export function generateEd25519KeyPair() {
  const seed = randomBytes(32);
  const rawPublicKey = ed25519.getPublicKey(seed);
  return {
    seed,
    rawPublicKey,
    privateKey: ed25519Pkcs8(seed),
    publicKey: { key: ed25519Spki(rawPublicKey), format: 'der', type: 'spki' } as const,
  };
}
