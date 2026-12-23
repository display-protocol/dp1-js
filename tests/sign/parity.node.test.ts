// What existing Node callers see is unchanged: the same bytes signed, the same verdicts, the
// same key containers accepted, `Buffer` handed back. Every claim is checked against
// `node:crypto` and `Buffer` themselves, which the implementation no longer uses.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as nodeSign,
  verify as nodeVerify,
  webcrypto,
} from 'node:crypto';
import {
  JcsTransform,
  NewEd25519Signer,
  NewEthereumSigner,
  Ed25519DIDKey,
  Ed25519PublicKeyFromDIDKey,
  PayloadHashString,
  SignLegacyEd25519,
  SignMultiEd25519,
  VerifyLegacyEd25519,
  VerifyMultiEd25519,
  VerifyMultiSignature,
  verifyPlaylist,
} from '../../src/index.js';
import {
  base64Decode,
  base64urlEncode,
  hexDecode,
  hexEncode,
  utf8Decode,
} from '../../src/bytes.js';
import { ed25519PublicKeyBytes, ed25519Sign, ed25519Verify } from '../../src/sign/ed25519.js';
import { signingDigest } from '../../src/sign/payload.js';
import { buildEdgeCases } from '../support/ed25519-edge-cases.js';
import vectors from './ed25519-vectors.json';

const spkiHeader = Buffer.from('302a300506032b6570032100', 'hex');
const rawDoc = '{"dpVersion":"1.1.0","title":"Parity é","items":[{"source":"https://a"}]}';

function opensslVerify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) {
  const key = createPublicKey({
    key: Buffer.concat([spkiHeader, publicKey]),
    format: 'der',
    type: 'spki',
  });
  return nodeVerify(null, message, key, signature);
}

test('verdicts match OpenSSL on freshly built edge cases', () => {
  const cases = buildEdgeCases(`parity ${randomBytes(8).toString('hex')}`, 60);
  let accepted = 0;
  for (const [index, c] of cases.entries()) {
    const want = opensslVerify(c.signature, c.message, c.publicKey);
    if (want) accepted++;
    assert.equal(
      ed25519Verify(c.signature, c.message, c.publicKey),
      want,
      `case ${index} (${c.kind}): key ${hexEncode(c.publicKey)} sig ${hexEncode(c.signature)} msg ${hexEncode(c.message)}`
    );
  }
  assert.ok(accepted > 60 && accepted < cases.length - 60, 'both verdicts are represented');
});

test('the pinned vectors still say what OpenSSL says', () => {
  for (const [index, v] of vectors.entries())
    assert.equal(
      opensslVerify(hexDecode(v.signature), hexDecode(v.message), hexDecode(v.publicKey)),
      v.valid,
      `vector ${index} (${v.kind}); regenerate with scripts/generate-ed25519-vectors.mjs`
    );
});

test('signatures and digests are byte-identical to node:crypto', async () => {
  for (let i = 0; i < 25; i++) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
    const message = randomBytes(i * 7);
    assert.equal(
      hexEncode(ed25519Sign(message, seed)),
      nodeSign(null, message, privateKey).toString('hex')
    );

    const doc = JSON.stringify({ title: `doc ${i}`, n: i, nested: { z: [1, 2.5, 'é'], a: null } });
    const digest = createHash('sha256')
      .update(Buffer.concat([JcsTransform(doc), Buffer.from('\n')]))
      .digest();
    assert.equal(hexEncode(signingDigest(doc)), digest.toString('hex'));
    assert.equal(PayloadHashString(doc), `sha256:${digest.toString('hex')}`);

    const sig = await SignMultiEd25519(doc, privateKey, 'curator', '2025-01-01T00:00:00Z');
    assert.equal(sig.sig, nodeSign(null, digest, privateKey).toString('base64url'));
    assert.equal(
      sig.kid,
      Ed25519DIDKey(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32))
    );
    assert.equal(
      SignLegacyEd25519(doc, privateKey),
      `ed25519:${nodeSign(null, digest, privateKey).toString('hex')}`
    );
  }
});

test('every key container node:crypto accepted is still accepted', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
  const pkcs8Pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  const encryptedPem = privateKey.export({
    format: 'pem',
    type: 'pkcs8',
    cipher: 'aes-256-cbc',
    passphrase: 'secret',
  });
  const webKey = await webcrypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', true, ['sign']);
  const want = SignLegacyEd25519(rawDoc, privateKey);

  // RFC 5958 v2: the same key with its public key attached, as non-OpenSSL toolchains write it.
  const rawPublic = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const pkcs8v2 = Buffer.concat([
    Buffer.from('3051020101300506032b657004220420', 'hex'),
    pkcs8.subarray(-32),
    Buffer.from('812100', 'hex'),
    rawPublic,
  ]);
  // Node 22.0–22.2 has no process.getBuiltinModule, so a container this package cannot read
  // itself — PKCS#8 v2, an encrypted PEM, a CryptoKey — throws there, as the Decisions say.
  const hasNodeCrypto = typeof process.getBuiltinModule === 'function';
  const privateForms: Array<[string, Parameters<typeof SignLegacyEd25519>[1]]> = [
    ['KeyObject', privateKey],
    ['PKCS#8 v2 DER Buffer', pkcs8v2],
    ['PKCS#8 v2 DER Uint8Array', new Uint8Array(pkcs8v2)],
    ['PKCS#8 v2 hex string', pkcs8v2.toString('hex')],
    ['PKCS#8 v2 base64 string', pkcs8v2.toString('base64')],
    ['PEM Buffer', Buffer.from(pkcs8Pem)],
    ['DER Buffer', pkcs8],
    ['DER Uint8Array', new Uint8Array(pkcs8)],
    ['hex string', pkcs8.toString('hex')],
    ['0x hex string', `0x${pkcs8.toString('hex')}`],
    ['base64 string', pkcs8.toString('base64')],
    ['base64url string', pkcs8.toString('base64url')],
    ['DER descriptor', { key: pkcs8, format: 'der', type: 'pkcs8' }],
    ['PEM descriptor', { key: pkcs8Pem, format: 'pem' }],
    ['PEM descriptor with type', { key: pkcs8Pem, format: 'pem', type: 'pkcs8' }],
    ['PEM Buffer descriptor', { key: Buffer.from(pkcs8Pem) }],
    ['JWK descriptor', { key: privateKey.export({ format: 'jwk' }), format: 'jwk' }],
    ['KeyObject descriptor', { key: privateKey }],
    ['encrypted PEM descriptor', { key: encryptedPem, format: 'pem', passphrase: 'secret' }],
    ['CryptoKey', webKey],
  ];
  const nodeOnlyPrivate = /^(PKCS#8 v2|encrypted PEM|CryptoKey)/;
  for (const [name, form] of privateForms) {
    if (!hasNodeCrypto && nodeOnlyPrivate.test(name)) {
      assert.throws(() => SignLegacyEd25519(rawDoc, form), /unsupported ed25519 private key/, name);
      assert.throws(() => NewEd25519Signer(form), /unsupported ed25519 private key/, name);
      continue;
    }
    assert.equal(SignLegacyEd25519(rawDoc, form), want, name);
    assert.equal(
      NewEd25519Signer(form).sign(new Uint8Array(32))[0],
      Ed25519DIDKey(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)),
      name
    );
  }
  assert.throws(() => SignLegacyEd25519(rawDoc, { key: encryptedPem, passphrase: 'wrong' }));
  assert.throws(() =>
    SignLegacyEd25519(rawDoc, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey)
  );
  assert.throws(() => SignLegacyEd25519(rawDoc, publicKey));

  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const spkiPem = publicKey.export({ format: 'pem', type: 'spki' });
  const publicForms: Array<[string, Parameters<typeof VerifyLegacyEd25519>[2]]> = [
    ['KeyObject', publicKey],
    ['SPKI DER Buffer', spki],
    ['SPKI DER Uint8Array', new Uint8Array(spki)],
    ['PKCS#8 DER Buffer', pkcs8],
    ['PKCS#8 v2 DER Buffer', pkcs8v2],
    ['PKCS#8 v2 DER Uint8Array', new Uint8Array(pkcs8v2)],
    ['private KeyObject', privateKey],
    ['PEM string', spkiPem],
    ['PEM Buffer', Buffer.from(spkiPem)],
    ['private PEM string', pkcs8Pem],
    ['DER descriptor', { key: spki, format: 'der', type: 'spki' }],
    ['PEM descriptor', { key: spkiPem, format: 'pem' }],
    ['JWK descriptor', { key: publicKey.export({ format: 'jwk' }), format: 'jwk' }],
    ['KeyObject descriptor', { key: publicKey }],
    ['encrypted private PEM', { key: encryptedPem, format: 'pem', passphrase: 'secret' }],
  ];
  const sig = await SignMultiEd25519(rawDoc, privateKey, 'curator', '2025-01-01T00:00:00Z');
  const other = generateKeyPairSync('ed25519').publicKey;
  const nodeOnlyPublic = /^(PKCS#8 v2|encrypted private PEM)/;
  for (const [name, form] of publicForms) {
    if (!hasNodeCrypto && nodeOnlyPublic.test(name)) {
      assert.throws(
        () => VerifyLegacyEd25519(rawDoc, want, form),
        /unsupported ed25519 public key/,
        name
      );
      continue;
    }
    assert.doesNotThrow(() => VerifyLegacyEd25519(rawDoc, want, form), name);
    assert.equal(VerifyMultiSignature(rawDoc, sig, form), true, name);
    assert.throws(() => VerifyLegacyEd25519('{"title":"other"}', want, form), name);
  }
  assert.throws(() => VerifyLegacyEd25519(rawDoc, want, other));
  assert.throws(() => VerifyMultiSignature(rawDoc, sig, other));
  assert.throws(() => VerifyLegacyEd25519(rawDoc, want, Buffer.alloc(32)));
  assert.equal(await verifyPlaylist({ ...JSON.parse(rawDoc), signature: want }, publicKey), true);
});

test('a signature made by node:crypto verifies, and one made here verifies in node:crypto', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const digest = Buffer.from(signingDigest(rawDoc));
  const kid = Ed25519DIDKey(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const fromNode = {
    alg: 'ed25519',
    kid,
    ts: '2025-01-01T00:00:00Z',
    payload_hash: PayloadHashString(rawDoc),
    role: 'curator',
    sig: nodeSign(null, digest, privateKey).toString('base64url'),
  };
  assert.doesNotThrow(() => VerifyMultiEd25519(rawDoc, fromNode));
  const fromHere = await SignMultiEd25519(rawDoc, privateKey, 'curator', '2025-01-01T00:00:00Z');
  assert.equal(nodeVerify(null, digest, publicKey, Buffer.from(fromHere.sig, 'base64url')), true);
  assert.equal(
    createPrivateKey(privateKey.export({ format: 'pem', type: 'pkcs8' })).type,
    'private'
  );
});

test('on Node the byte-returning functions still return Buffer', () => {
  const canonical = JcsTransform(Buffer.from('{"b":1,"a":2}'));
  assert.ok(Buffer.isBuffer(canonical));
  assert.equal(canonical.toString('utf8'), '{"a":2,"b":1}');
  assert.deepEqual(JcsTransform(new Uint8Array(Buffer.from('{"b":1,"a":2}'))), canonical);

  const { privateKey } = generateKeyPairSync('ed25519');
  const [kid, signature] = NewEd25519Signer(privateKey).sign(new Uint8Array(32));
  assert.ok(Buffer.isBuffer(signature));
  assert.equal(signature.toString('hex').length, 128);
  const publicKey = Ed25519PublicKeyFromDIDKey(kid);
  assert.ok(Buffer.isBuffer(publicKey));
  assert.equal(publicKey.length, 32);
  const [, ethSignature] = NewEthereumSigner(Buffer.alloc(32, 7), 1).sign(new Uint8Array(32));
  assert.ok(Buffer.isBuffer(ethSignature));
  assert.equal(ethSignature.length, 65);
});

test('the decoders agree with Buffer on arbitrary input', () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/-_=\n\t .*é%';
  for (let i = 0; i < 4000; i++) {
    const noise = randomBytes(1 + (i % 48));
    // Mostly valid text with the occasional stray character, the shape real input has.
    let text = '';
    for (const byte of noise) text += alphabet[byte % (i % 3 === 0 ? alphabet.length : 64)];
    if (i % 5 === 0) text += '='.repeat(i % 3);
    assert.equal(
      hexEncode(base64Decode(text)),
      Buffer.from(text, 'base64url').toString('hex'),
      JSON.stringify(text)
    );
    assert.equal(
      hexEncode(base64Decode(text)),
      Buffer.from(text, 'base64').toString('hex'),
      JSON.stringify(text)
    );

    assert.equal(base64urlEncode(noise), noise.toString('base64url'));
    assert.equal(hexEncode(noise), noise.toString('hex'));
    assert.equal(utf8Decode(noise), noise.toString('utf8'));

    const hexish =
      noise.toString('hex').slice(0, -(i % 2) || undefined) + (i % 7 === 0 ? 'zz12' : '');
    assert.equal(hexEncode(hexDecode(hexish)), Buffer.from(hexish, 'hex').toString('hex'), hexish);
  }
});

test('a Buffer key is copied: clearing it afterwards changes neither the signer nor the key read', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const message = Buffer.from('hello');
  const input = Buffer.from(pkcs8);
  const signer = NewEd25519Signer(input);
  const [kid, before] = signer.sign(message);
  input.fill(0);
  const [kidAfter, after] = signer.sign(message);
  assert.equal(kidAfter, kid);
  assert.deepEqual(after, before);
  assert.ok(nodeVerify(null, message, publicKey, after));

  const spkiInput = Buffer.from(spki);
  const key = ed25519PublicKeyBytes(spkiInput);
  spkiInput.fill(0);
  assert.equal(Buffer.from(key).toString('hex'), spki.subarray(-32).toString('hex'));
});

test('without process.getBuiltinModule (Node 22.0–22.2) the containers only node:crypto reads throw an explicit error', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' });
  const pkcs8Pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  const encryptedPem = privateKey.export({
    format: 'pem',
    type: 'pkcs8',
    cipher: 'aes-256-cbc',
    passphrase: 'secret',
  });
  const pkcs8v2 = Buffer.concat([
    Buffer.from('3051020101300506032b657004220420', 'hex'),
    pkcs8.subarray(-32),
    Buffer.from('812100', 'hex'),
    publicKey.export({ format: 'der', type: 'spki' }).subarray(-32),
  ]);
  const webKey = await webcrypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', true, ['sign']);
  const want = SignLegacyEd25519(rawDoc, privateKey);
  const proc = process as { getBuiltinModule?: unknown };
  const original = proc.getBuiltinModule;
  proc.getBuiltinModule = undefined;
  try {
    // A bare PEM Buffer is read by this package itself, with no node:crypto.
    assert.equal(SignLegacyEd25519(rawDoc, Buffer.from(pkcs8Pem)), want);
    assert.equal(SignLegacyEd25519(rawDoc, new Uint8Array(Buffer.from(pkcs8Pem))), want);
    for (const form of [
      pkcs8v2,
      { key: encryptedPem, format: 'pem', passphrase: 'secret' },
      webKey,
    ])
      assert.throws(
        () => SignLegacyEd25519(rawDoc, form as never),
        /unsupported ed25519 private key/
      );
    assert.throws(
      () => VerifyLegacyEd25519(rawDoc, want, pkcs8v2),
      /unsupported ed25519 public key/
    );
    // What this package reads itself still works.
    assert.equal(SignLegacyEd25519(rawDoc, pkcs8), want);
  } finally {
    proc.getBuiltinModule = original;
  }
});
