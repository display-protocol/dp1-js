/**
 * Builds Ed25519 signatures on which implementations disagree: small-order and mixed-order
 * public keys and `R` values, non-canonical point encodings, `S` outside the group order. An
 * honest signer never produces these, so ordinary round-trip tests cannot tell a verifier that
 * follows OpenSSL and Go from one that does not; these can.
 *
 * Used twice: `scripts/generate-ed25519-vectors.mjs` pins a set with the verdict `node:crypto`
 * gives each, for the runtimes that have no `node:crypto` to ask; and the Node-only parity test
 * builds a larger set and asks `node:crypto` directly.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';

export type EdgeCase = {
  kind: string;
  publicKey: Uint8Array;
  message: Uint8Array;
  signature: Uint8Array;
};

const Point = ed25519.Point;
const order = Point.Fn.ORDER;
const fieldPrime = Point.Fp.ORDER;

function littleEndian(value: bigint, length = 32) {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return out;
}

function fromLittleEndian(bytes: Uint8Array) {
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[i]);
  return value;
}

function concat(...parts: Uint8Array[]) {
  return Uint8Array.from(parts.flatMap(part => [...part]));
}

function challenge(r: Uint8Array, a: Uint8Array, message: Uint8Array) {
  return fromLittleEndian(sha512(concat(r, a, message))) % order;
}

/** Deterministic byte stream, so a seed names one exact set of cases. */
function byteStream(seed: string) {
  let counter = 0;
  return (length: number) => {
    const out = new Uint8Array(length);
    for (let filled = 0; filled < length; counter++) {
      const block = sha512(new TextEncoder().encode(`${seed}:${counter}`));
      out.set(block.subarray(0, Math.min(block.length, length - filled)), filled);
      filled += block.length;
    }
    return out;
  };
}

export function buildEdgeCases(seed: string, rounds: number): EdgeCase[] {
  const next = byteStream(seed);
  const scalar = () => (fromLittleEndian(next(40)) % (order - 1n)) + 1n;

  // A point of order 8, and from it the whole torsion subgroup.
  let generator: InstanceType<typeof Point> | undefined;
  while (!generator) {
    try {
      const candidate = Point.fromBytes(next(32), true);
      const torsion = candidate.multiplyUnsafe(order - 1n).add(candidate);
      if (!torsion.is0() && !torsion.multiplyUnsafe(4n).is0()) generator = torsion;
    } catch {
      // not a curve point; draw again
    }
  }
  const torsionPoints = [Point.ZERO];
  for (let i = 1; i < 8; i++) torsionPoints.push(generator.multiplyUnsafe(BigInt(i)));

  // Every encoding of a small-order point: the canonical one, plus `y + p` and a set sign bit
  // on `x = 0` where those exist.
  const smallOrder = torsionPoints.map(point => point.toBytes());
  for (const point of torsionPoints) {
    const { x, y } = point.toAffine();
    if (y < 19n) {
      for (const sign of [0, 1]) {
        const bytes = littleEndian(y + fieldPrime);
        bytes[31] |= sign << 7;
        smallOrder.push(bytes);
      }
    }
    if (x === 0n) {
      const bytes = littleEndian(y);
      bytes[31] |= 0x80;
      smallOrder.push(bytes);
    }
  }

  const cases: EdgeCase[] = [];
  const zero = littleEndian(0n);

  // Every small-order key against every small-order R, S = 0: a few of these satisfy even the
  // strict equation, and a verifier must agree on exactly which.
  const fixedMessage = next(16);
  for (const publicKey of smallOrder)
    for (const r of smallOrder)
      cases.push({
        kind: 'small-order key and R',
        publicKey,
        message: fixedMessage,
        signature: concat(r, zero),
      });

  for (let round = 0; round < rounds; round++) {
    const message = next(1 + (round % 40));
    const a = scalar();
    const r = scalar();

    const smallR = smallOrder[(round * 7 + 3) % smallOrder.length];

    // An honest scalar under a key and an R that each carry a torsion component.
    const publicKey = Point.BASE.multiply(a)
      .add(torsionPoints[round % 8])
      .toBytes();
    const rBytes = Point.BASE.multiply(r)
      .add(torsionPoints[(round >> 3) % 8])
      .toBytes();
    const s = (r + challenge(rBytes, publicKey, message) * a) % order;
    cases.push({
      kind: 'mixed-order key or R',
      publicKey,
      message,
      signature: concat(rBytes, littleEndian(s)),
    });
    cases.push({
      kind: 'S not reduced',
      publicKey,
      message,
      signature: concat(rBytes, littleEndian(s + order)),
    });

    // Small-order R under an otherwise ordinary key.
    const s2 = (challenge(smallR, publicKey, message) * a) % order;
    cases.push({
      kind: 'small-order R',
      publicKey,
      message,
      signature: concat(smallR, littleEndian(s2)),
    });

    // The ordinary case, and one flipped bit of it.
    const seedBytes = next(32);
    const honestKey = ed25519.getPublicKey(seedBytes);
    const honest = ed25519.sign(message, seedBytes);
    cases.push({ kind: 'honest', publicKey: honestKey, message, signature: honest });
    const tampered = honest.slice();
    tampered[round % 64] ^= 1 << (round % 8);
    cases.push({ kind: 'tampered', publicKey: honestKey, message, signature: tampered });
  }
  return cases;
}
