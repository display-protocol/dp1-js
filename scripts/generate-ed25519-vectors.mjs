/**
 * Pins what OpenSSL (through `node:crypto`) answers for a fixed set of Ed25519 edge cases, in
 * `tests/sign/ed25519-vectors.json`. The portable test checks the package's verifier against
 * that file in a browser and in workerd, where there is no `node:crypto` to ask; the Node-only
 * parity test re-checks the file against `node:crypto` on every run, so it cannot go stale.
 *
 * Usage: `node --experimental-strip-types scripts/generate-ed25519-vectors.mjs` (Node >= 22.6).
 */
import { createPublicKey, verify } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildEdgeCases } from '../tests/support/ed25519-edge-cases.ts';

const spkiHeader = Buffer.from('302a300506032b6570032100', 'hex');
const hex = bytes => Buffer.from(bytes).toString('hex');

function opensslVerdict({ publicKey, message, signature }) {
  const key = createPublicKey({
    key: Buffer.concat([spkiHeader, Buffer.from(publicKey)]),
    format: 'der',
    type: 'spki',
  });
  return verify(null, message, key, signature);
}

const vectors = buildEdgeCases('dp1-js ed25519 vectors v1', 24)
  .map(c => ({
    kind: c.kind,
    publicKey: hex(c.publicKey),
    message: hex(c.message),
    signature: hex(c.signature),
    valid: opensslVerdict(c),
  }))
  // The small-order cross product is mostly refusals; keep every acceptance and a sample of the
  // rest, so the file stays small.
  .filter((v, i) => v.kind !== 'small-order key and R' || v.valid || i % 8 === 0);

const out = fileURLToPath(new URL('../tests/sign/ed25519-vectors.json', import.meta.url));
writeFileSync(out, `${JSON.stringify(vectors, null, 2)}\n`);
const tally = {};
for (const v of vectors) tally[`${v.kind}: ${v.valid}`] = (tally[`${v.kind}: ${v.valid}`] ?? 0) + 1;
console.log(`wrote ${vectors.length} vectors to ${out}`, tally);
