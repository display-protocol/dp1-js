import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import {
  base64urlDecodeStrict,
  base64urlEncode,
  concatBytes,
  hexDecode,
  hexEncode,
  isBytes,
  textOf,
  toRuntimeBytes,
  utf8Encode,
  type RuntimeBytes,
} from '../bytes.js';
import { parseDateTime } from '../datetime.js';
import {
  CodedError,
  ErrNoLegacySignature,
  ErrNoSignatures,
  ErrNoTrustedKeys,
  ErrSigInvalid,
  ErrUnsupportedAlg,
} from '../errors.js';
import { stringifyDocument } from '../jcs/index.js';
import { payloadHashString, verifyPayloadHash, signingDigest } from './payload.js';
import {
  ed25519PublicKeyBytes,
  ed25519PublicKeyFromSeed,
  ed25519Seed,
  ed25519Sign,
  ed25519Verify,
  type Ed25519PrivateKeyInput,
  type Ed25519PublicKeyInput,
} from './ed25519.js';

export type {
  Ed25519PrivateKeyInput,
  Ed25519PublicKeyInput,
  KeyDescriptorLike,
  KeyObjectLike,
} from './ed25519.js';
export type { RuntimeBytes } from '../bytes.js';

export { payloadHashString as PayloadHashString, verifyPayloadHash as VerifyPayloadHash };

export const RoleCurator = 'curator';
export const RoleFeed = 'feed';
export const RoleAgent = 'agent';
export const RoleInstitution = 'institution';
export const RoleLicensor = 'licensor';
/** Channel signatures only (channels extension); playlists do not allow this role. */
export const RolePublisher = 'publisher';

const playlistRoles: ReadonlySet<string> = new Set([
  RoleCurator,
  RoleFeed,
  RoleAgent,
  RoleInstitution,
  RoleLicensor,
]);
const channelRoles: ReadonlySet<string> = new Set([...playlistRoles, RolePublisher]);
/** Profile signatures only (core profile.md §5.1): the subject signing its own profile. */
export const RoleSubject = 'subject';
const profileRoles: ReadonlySet<string> = new Set([
  RoleSubject,
  RolePublisher,
  RoleInstitution,
  RoleAgent,
  RoleFeed,
]);

/** Which schema's `signatures[].role` enum the signature is for. Defaults to `'playlist'`. */
export type SignDocumentKind = 'playlist' | 'channel' | 'profile';

function assertRole(role: string, kind: SignDocumentKind | undefined) {
  const allowed =
    kind === 'channel' ? channelRoles : kind === 'profile' ? profileRoles : playlistRoles;
  if (!allowed.has(role))
    throw new Error(`dp1: role "${role}" is not allowed for a ${kind ?? 'playlist'} signature`);
}

export const AlgEd25519 = 'ed25519';
export const AlgEIP191 = 'eip191';
export const AlgECDSASecp256k1 = 'ecdsa-secp256k1';
export const AlgECDSAP256 = 'ecdsa-p256';

const didKeyPrefix = 'did:key:';
const didPkhPrefix = 'did:pkh:eip155:';
const base58Alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

type Verifier = {
  alg(): string;
  verifySignature(kid: string, sigBytes: Uint8Array, digest: Uint8Array): void;
};
export type Signer = { alg(): string; sign(digest: Uint8Array): [string, Uint8Array] };
/** A signer whose key answers later: a browser wallet, a remote signing service, an HSM. */
export type AsyncSigner = {
  alg(): string;
  sign(digest: Uint8Array): Promise<[string, Uint8Array]>;
};
type Raw = Uint8Array | string;
type SignatureLike = { alg: string; kid: string; sig: string; payload_hash: string };

const verifiers = new Map<string, Verifier>();
let defaultsRegistered = false;

export function RegisterVerifier(v: Verifier) {
  verifiers.set(String(v.alg()).toLowerCase(), v);
}

export function GetVerifier(alg: string) {
  ensureDefaultVerifiers();
  const v = verifiers.get(String(alg).toLowerCase());
  if (!v) throw new Error(`${ErrUnsupportedAlg.message}: "${alg}"`);
  return v;
}

export function SupportedAlgorithms() {
  ensureDefaultVerifiers();
  return [...verifiers.keys()].sort();
}

export function SignMulti(
  raw: Raw,
  signer: Signer,
  role: string,
  ts: string,
  kind?: SignDocumentKind
) {
  const prepared = prepareSignature(raw, role, kind);
  return assembleSignature(signer, signer.sign(prepared.digest), prepared, role, ts);
}

/**
 * {@link SignMulti} for a signer that returns a Promise. A synchronous signer is accepted too.
 * The payload is hashed before the signer is called, so changing `raw` while a wallet prompt is
 * open does not change what is signed. A rejection from the signer is passed through.
 */
export async function SignMultiAsync(
  raw: Raw,
  signer: Signer | AsyncSigner,
  role: string,
  ts: string,
  kind?: SignDocumentKind
) {
  const prepared = prepareSignature(raw, role, kind);
  return assembleSignature(signer, await signer.sign(prepared.digest), prepared, role, ts);
}

function prepareSignature(raw: Raw, role: string, kind: SignDocumentKind | undefined) {
  assertRole(role, kind);
  return { digest: signingDigest(raw), payload_hash: payloadHashString(raw) };
}

function assembleSignature(
  signer: Signer | AsyncSigner,
  [kid, sigBytes]: [string, Uint8Array],
  { payload_hash }: { payload_hash: string },
  role: string,
  ts: string
) {
  return {
    alg: signer.alg(),
    kid,
    ts,
    payload_hash,
    role,
    sig: base64urlEncode(sigBytes),
  };
}

const ethereumMessagePrefix = utf8Encode('\x19Ethereum Signed Message:\n32');

export function Ed25519DIDKey(pub: Uint8Array) {
  if (pub.length !== 32) throw new Error(`ed25519 public key must be 32 bytes, got ${pub.length}`);
  return `${didKeyPrefix}z${encodeBase58btc(Uint8Array.from([0xed, 0x01, ...pub]))}`;
}

export function Ed25519PublicKeyFromDIDKey(kid: string): RuntimeBytes {
  if (!String(kid).toLowerCase().startsWith(didKeyPrefix))
    throw new Error('kid must use did:key form');
  const multibase = String(kid).slice(didKeyPrefix.length);
  if (!multibase.startsWith('z')) throw new Error('did:key must use multibase base58btc');
  const data = decodeBase58btc(multibase.slice(1));
  if (data.length !== 34 || data[0] !== 0xed || data[1] !== 0x01)
    throw new Error('did:key is not ed25519-pub multicodec');
  return toRuntimeBytes(data.subarray(2));
}

/**
 * Apply the EIP-55 mixed-case checksum to a 40-character lowercase hex address.
 * The hash is taken over the ASCII of the lowercase hex string, not the address bytes.
 */
function eip55Checksum(lowerHex: string) {
  const hash = hexEncode(keccak_256(utf8Encode(lowerHex)));
  let out = '0x';
  for (let i = 0; i < lowerHex.length; i++) {
    out += parseInt(hash[i], 16) >= 8 ? lowerHex[i].toUpperCase() : lowerHex[i];
  }
  return out;
}

/**
 * Build a CAIP-10 `did:pkh:eip155:{chainID}:{address}` identifier.
 * The address is normalized to EIP-55 mixed-case checksum form, matching
 * dp1-go's `EthereumAddressToDIDPKH`, so both implementations emit byte-identical
 * `kid` strings for the same key.
 */
export function EthereumAddressToDIDPKH(addr: string, chainID: number) {
  const hex = String(addr).toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{40}$/.test(hex)) throw new Error('invalid ethereum address');
  if (!Number.isInteger(chainID) || chainID < 1)
    throw new Error(`chainID must be a positive integer, got ${chainID}`);
  return `${didPkhPrefix}${chainID}:${eip55Checksum(hex)}`;
}

/**
 * Parse a `did:pkh:eip155:{chainID}:{address}` identifier.
 * Returns the address in EIP-55 checksum form regardless of the input casing.
 * As in dp1-go, an all-lowercase address is accepted, but a mixed-case address
 * whose checksum does not validate is rejected rather than silently trusted.
 */
export function EthereumAddressFromDIDPKH(kid: string) {
  const parts = String(kid).split(':');
  if (parts.length !== 5 || parts[0] !== 'did' || parts[1] !== 'pkh' || parts[2] !== 'eip155') {
    throw new Error('kid must use did:pkh:eip155:{chainID}:{address}');
  }
  const chainID = Number(parts[3]);
  const addr = parts[4];
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr) || !Number.isInteger(chainID) || chainID < 1)
    throw new Error('invalid did:pkh');

  const checksummed = eip55Checksum(addr.slice(2).toLowerCase());
  if (addr !== checksummed && addr !== addr.toLowerCase())
    throw new Error(`ethereum address checksum mismatch in did:pkh: got ${addr}`);

  return [checksummed, chainID] as const;
}

class Ed25519Verifier {
  alg() {
    return AlgEd25519;
  }
  verifySignature(kid: string, sigBytes: Uint8Array, digest: Uint8Array) {
    const pub = Ed25519PublicKeyFromDIDKey(kid);
    if (sigBytes.length !== 64)
      throw new Error(
        `${ErrSigInvalid.message}: ed25519 signature must be 64 bytes, got ${sigBytes.length}`
      );
    if (!ed25519Verify(sigBytes, digest, pub)) throw ErrSigInvalid;
  }
}

class Eip191Verifier {
  alg() {
    return AlgEIP191;
  }
  verifySignature(kid: string, sigBytes: Uint8Array, digest: Uint8Array) {
    const [addr] = EthereumAddressFromDIDPKH(kid);
    if (sigBytes.length !== 65)
      throw new Error(
        `${ErrSigInvalid.message}: ethereum signature must be 65 bytes, got ${sigBytes.length}`
      );
    const msg = keccak_256(concatBytes(ethereumMessagePrefix, digest));
    // Wallets (personal_sign / eth_sign, e.g. MetaMask) and dp1-go encode signatures
    // as the Ethereum-standard `r(32) || s(32) || v(1)`; noble's `recoverPublicKey`
    // helper instead expects its own "recovered" layout with the recovery byte first,
    // so parse the standard layout explicitly. Wallets set v = 27/28 and dp1-go sets
    // 0/1; ids 2/3 stay in range since noble and go-ethereum both accept them.
    const recovery = sigBytes[64] >= 27 ? sigBytes[64] - 27 : sigBytes[64];
    const sig = secp256k1.Signature.fromBytes(sigBytes.subarray(0, 64), 'compact').addRecoveryBit(
      recovery
    );
    const recoveredPub = sig.recoverPublicKey(msg).toBytes(false);
    const recovered = `0x${hexEncode(keccak_256(recoveredPub.subarray(1)).subarray(-20))}`;
    if (recovered.toLowerCase() !== addr.toLowerCase()) throw ErrSigInvalid;
  }
}

/**
 * Register the built-in `ed25519` and `eip191` verifiers on the first read of the registry.
 *
 * These two registrations used to run at module scope, which made merely importing the package a
 * side effect and so kept `"sideEffects": false` out of `package.json` — without that field a
 * bundler cannot drop the ~853 KB validator chunk for a consumer that only parses documents.
 * Registering on demand means the registry is filled by the same call that reads it, so no import
 * order can observe it empty.
 *
 * Precedence is unchanged from module-scope registration: a consumer's `RegisterVerifier` always
 * wins. Registering after first use overwrites the default, as before; registering *before* first
 * use is preserved here, because a default never replaces an algorithm already in the map.
 *
 * Kept below the two classes, where the module-scope calls were, so a `GetVerifier` reached at
 * import time through some future circular import would still see them initialized. The flag is
 * set after the loop, so a constructor that ever starts throwing surfaces its own error on the
 * next call rather than leaving the registry permanently empty.
 */
function ensureDefaultVerifiers() {
  if (defaultsRegistered) return;
  for (const v of [new Ed25519Verifier(), new Eip191Verifier()]) {
    const alg = String(v.alg()).toLowerCase();
    if (!verifiers.has(alg)) verifiers.set(alg, v);
  }
  defaultsRegistered = true;
}

export function NewEd25519Signer(privateKey: Ed25519PrivateKeyInput) {
  const seed = ed25519Seed(privateKey);
  return {
    alg: () => AlgEd25519,
    sign: (digest: Uint8Array): [string, RuntimeBytes] => [
      Ed25519DIDKey(ed25519PublicKeyFromSeed(seed)),
      toRuntimeBytes(ed25519Sign(digest, seed)),
    ],
  };
}

export function NewEthereumSigner(privateKey: Uint8Array | string, chainID: number) {
  return {
    alg: () => AlgEIP191,
    sign: (digest: Uint8Array): [string, RuntimeBytes] => {
      const msg = keccak_256(concatBytes(ethereumMessagePrefix, digest));
      const recoveredFormat = secp256k1.sign(
        msg,
        privateKey as Parameters<typeof secp256k1.sign>[1],
        { format: 'recovered', prehash: false }
      );
      // noble packs `recovery || r || s`. Re-pack into the Ethereum-standard wire
      // format `r || s || v` (v = recovery id + 27) so signatures are interoperable
      // with wallets (MetaMask personal_sign / eth_sign) and dp1-go.
      const sig = new Uint8Array(65);
      sig.set(recoveredFormat.subarray(1), 0);
      sig[64] = recoveredFormat[0] + 27;
      const pub = secp256k1.getPublicKey(
        privateKey as Parameters<typeof secp256k1.getPublicKey>[0],
        false
      );
      const addr = `0x${hexEncode(keccak_256(pub.subarray(1)).subarray(-20))}`;
      return [EthereumAddressToDIDPKH(addr, chainID), toRuntimeBytes(sig)];
    },
  };
}

/**
 * An `eip191` signer backed by a wallet, for {@link SignMultiAsync} and `SignProfileAsync`.
 * The private key stays in the wallet.
 *
 * `signMessage` must sign the bytes it is given as an EIP-191 personal message
 * (`personal_sign`), which adds the `\x19Ethereum Signed Message:\n32` prefix itself; do not
 * prefix or hash them first, and do not pass them as UTF-8 text. It returns the 65-byte
 * `r || s || v` signature as bytes or a hex string.
 *
 * The returned signature is checked against `address` before it is accepted, so a wallet that
 * signed with another account, or a contract wallet (EIP-1271 / EIP-6492), whose signature
 * cannot be verified from `did:pkh` alone, throws `ErrSigInvalid` instead of producing a
 * document that fails verification.
 */
export function NewEthereumWalletSigner(
  address: string,
  chainID: number,
  signMessage: (message: Uint8Array) => Promise<Uint8Array | string>
): AsyncSigner {
  const kid = EthereumAddressToDIDPKH(address, chainID);
  return {
    alg: () => AlgEIP191,
    sign: async (digest: Uint8Array): Promise<[string, RuntimeBytes]> => {
      const signed = await signMessage(new Uint8Array(digest));
      const sig = walletSignatureBytes(signed);
      try {
        new Eip191Verifier().verifySignature(kid, sig, digest);
      } catch {
        throw new Error(
          `${ErrSigInvalid.message}: the wallet's signature does not verify for ${kid}`
        );
      }
      return [kid, toRuntimeBytes(sig)];
    },
  };
}

/** A wallet's signature as a copy of its 65 bytes, with `v` as 27/28 like `NewEthereumSigner`. */
function walletSignatureBytes(signed: Uint8Array | string) {
  let bytes: Uint8Array;
  if (typeof signed === 'string') {
    const hex = signed.replace(/^0x/i, '');
    if (!/^[0-9a-fA-F]{130}$/.test(hex))
      throw new Error(`${ErrSigInvalid.message}: wallet signature must be 65 bytes of hex`);
    bytes = hexDecode(hex);
  } else {
    if (!isBytes(signed) || signed.length !== 65)
      throw new Error(`${ErrSigInvalid.message}: wallet signature must be 65 bytes`);
    bytes = new Uint8Array(signed);
  }
  if (bytes[64] < 2) bytes[64] += 27;
  return bytes;
}

export async function SignMultiEd25519(
  raw: Raw,
  privateKey: Ed25519PrivateKeyInput,
  role: string,
  ts: string,
  kid?: string,
  kind?: SignDocumentKind
) {
  const sig = SignMulti(raw, NewEd25519Signer(privateKey), role, ts, kind);
  if (kid && kid !== sig.kid) {
    throw new Error('dp1: kid override must match the Ed25519 signing key');
  }
  if (kid) sig.kid = kid;
  return sig;
}

export async function SignMultiEIP191(
  raw: Raw,
  privateKey: Uint8Array | string,
  chainID: number,
  role: string,
  ts: string,
  kind?: SignDocumentKind
) {
  return SignMulti(raw, NewEthereumSigner(privateKey, chainID), role, ts, kind);
}

export function SignLegacyEd25519(raw: Raw, privateKey: Ed25519PrivateKeyInput) {
  return `ed25519:${hexEncode(ed25519Sign(signingDigest(raw), ed25519Seed(privateKey)))}`;
}

export function VerifyLegacyEd25519(raw: Raw, legacySig: string, pub: Ed25519PublicKeyInput) {
  const bytes = parseLegacySignature(legacySig);
  if (!ed25519Verify(bytes, signingDigest(raw), ed25519PublicKeyBytes(pub))) throw ErrSigInvalid;
}

/**
 * Verify a document's deprecated top-level `signature` (§7.1.2) against the keys the caller
 * already trusts, and return the one that signed. The public key is not in the document, so the
 * trust set is the whole of the authorship claim; resolving it (JWKS, a capsule root, pinned
 * keys) is the caller's. `signatures` is not looked at: a player holding a document with both
 * verifies `signatures` (§7.1.3).
 *
 * Throws `ErrNoLegacySignature` when the member is absent, `null` or empty, `ErrNoTrustedKeys`
 * for an empty trust set, and `ErrSigInvalid` when the value is malformed or no trusted key
 * verifies it. A trusted key that is not an Ed25519 public key throws even when another one
 * would verify: a trust set with a bad entry is misconfigured.
 */
export function VerifyLegacySignatureJSON<K extends Ed25519PublicKeyInput>(
  raw: Raw,
  trustedKeys: Iterable<K>
): K {
  const envelope: unknown = JSON.parse(textOf(raw));
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope))
    throw new Error('dp1: document must be a JSON object');
  const legacySig = (envelope as { signature?: unknown }).signature;
  if (legacySig === undefined || legacySig === null || legacySig === '') throw ErrNoLegacySignature;
  if (typeof legacySig !== 'string')
    throw new Error(`${ErrSigInvalid.message}: legacy signature must be a string`);
  const keys = [...trustedKeys].map(key => [key, ed25519PublicKeyBytes(key)] as const);
  if (keys.length === 0) throw ErrNoTrustedKeys;
  const bytes = parseLegacySignature(legacySig);
  const digest = signingDigest(raw);
  const match = keys.find(([, publicKey]) => ed25519Verify(bytes, digest, publicKey));
  if (!match) throw ErrSigInvalid;
  return match[0];
}

function parseLegacySignature(legacySig: string) {
  if (!legacySig) throw new Error(`${ErrSigInvalid.message}: empty legacy signature`);
  if (!legacySig.startsWith('ed25519:'))
    throw new Error(`${ErrSigInvalid.message}: expected prefix "ed25519:"`);
  const bytes = decodeLegacySignatureBytes(legacySig.slice(8));
  if (bytes.length !== 64)
    throw new Error(`${ErrSigInvalid.message}: bad signature length ${bytes.length}`);
  return bytes;
}

function decodeLegacySignatureBytes(encoded: string) {
  const trimmed = encoded.trim();
  // §7.1.2: `ed25519:<hex>`. A `0x` prefix is not hex and is refused with everything else.
  if (!/^[0-9a-fA-F]+$/.test(trimmed) || trimmed.length % 2 !== 0) {
    return new Uint8Array(0);
  }
  return hexDecode(trimmed);
}

export function VerifyMultiSignature(
  raw: Raw,
  sig: SignatureLike,
  publicKey?: Ed25519PublicKeyInput
) {
  verifyPayloadHash(raw, sig.payload_hash);
  const digest = signingDigest(raw);
  const verifier = GetVerifier(sig.alg);
  const sigBytes = base64urlDecodeStrict(sig.sig);
  if (!sigBytes) throw new Error(`${ErrSigInvalid.message}: sig must be unpadded base64url`);
  if (sig.alg === AlgEd25519 && publicKey) {
    if (!ed25519Verify(sigBytes, digest, ed25519PublicKeyBytes(publicKey))) throw ErrSigInvalid;
    return true;
  }
  return verifier.verifySignature(sig.kid, sigBytes, digest);
}

export function VerifyMultiEd25519(raw: Raw, sig: SignatureLike) {
  if (String(sig.alg).toLowerCase() !== AlgEd25519)
    throw new CodedError(ErrUnsupportedAlg.message, `"${sig.alg}"`);
  return VerifyMultiSignature(raw, sig);
}

function decodeBase58btc(input: string) {
  if (!input) return new Uint8Array(0);

  let value = 0n;
  for (const char of input) {
    const digit = base58Alphabet.indexOf(char);
    if (digit < 0) {
      throw new Error('did:key must use multibase base58btc');
    }
    value = value * 58n + BigInt(digit);
  }

  const bytes: number[] = [];
  while (value > 0n) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }

  let leadingZeros = 0;
  for (const char of input) {
    if (char !== '1') break;
    leadingZeros++;
  }

  return Uint8Array.from([...new Array(leadingZeros).fill(0), ...bytes]);
}

function encodeBase58btc(bytes: Uint8Array) {
  if (bytes.length === 0) return '';

  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) + BigInt(byte);
  }

  let out = '';
  while (value > 0n) {
    const rem = Number(value % 58n);
    out = base58Alphabet[rem] + out;
    value /= 58n;
  }

  let leadingZeros = 0;
  for (const byte of bytes) {
    if (byte !== 0) break;
    leadingZeros++;
  }

  return `${'1'.repeat(leadingZeros)}${out}`;
}

/**
 * Optional trust policy for `VerifyMultiSignaturesJSON` and the `Verify*Signatures` wrappers.
 * Without it the functions only prove integrity: every signature matches the `kid` embedded in
 * itself, so anyone can mint a key and re-sign a document. A player passes `trustedKids` to
 * also establish who signed. A signature's `role` and `ts` are not covered by what it signs
 * (the digest is over the document body alone), so neither is a trust signal: there is
 * deliberately no role policy here.
 */
export type VerifyPolicy = {
  /** When set, at least one signature from a listed `kid` must verify. Signatures from other kids still have to verify cryptographically but are not counted as trusted, so they neither fail nor satisfy the policy. */
  trustedKids?: Iterable<string>;
  /** Reject signatures whose `ts` is later than `now` plus `maxClockSkewMs`. */
  rejectFutureTimestamps?: boolean;
  /** Clock for `rejectFutureTimestamps`; defaults to the current time. */
  now?: Date;
  /** Tolerated clock skew in milliseconds; defaults to 5 minutes (§7.1.1). */
  maxClockSkewMs?: number;
};

/** Canonical form of a `kid` for trust comparison: `did:pkh:eip155` addresses are EIP-55 checksummed. */
function canonicalKid(kid: unknown) {
  const k = String(kid);
  if (!k.toLowerCase().startsWith(didPkhPrefix)) return k;
  try {
    const [addr, chainID] = EthereumAddressFromDIDPKH(k);
    return EthereumAddressToDIDPKH(addr, chainID);
  } catch {
    return k;
  }
}

export function VerifyMultiSignaturesJSON(raw: Raw, policy?: VerifyPolicy) {
  const envelope = JSON.parse(textOf(raw));
  if (!Array.isArray(envelope?.signatures) || envelope.signatures.length === 0)
    throw ErrNoSignatures;
  const trusted = policy?.trustedKids ? new Set([...policy.trustedKids].map(canonicalKid)) : null;
  const failed = [];
  let trustedVerified = 0;
  for (const sig of envelope.signatures) {
    try {
      VerifyMultiSignature(raw, sig);
      // A valid signature from an unlisted kid is simply not counted: it neither fails the
      // document nor satisfies the policy.
      if (trusted && !trusted.has(canonicalKid(sig.kid))) continue;
      trustedVerified++;
      if (policy?.rejectFutureTimestamps) {
        const ts = parseDateTime(sig.ts);
        const limit = (policy.now ?? new Date()).getTime() + (policy.maxClockSkewMs ?? 300_000);
        if (!Number.isFinite(ts) || ts > limit)
          throw new Error('dp1: signature ts is in the future');
      }
    } catch {
      failed.push(sig);
    }
  }
  if (failed.length === 0 && trusted && trustedVerified === 0) {
    return [false, null, new Error('dp1: no verified signature from a trusted kid')] as const;
  }
  return [failed.length === 0, failed.length ? failed : null, null] as const;
}

export function VerifyPlaylistSignatures(raw: Raw, policy?: VerifyPolicy) {
  return VerifyMultiSignaturesJSON(raw, policy);
}
/**
 * @deprecated The DP-1 spec removed the Playlist-Group (Exhibition) object
 * (display-protocol/dp1#41): channels superseded it before it saw production use, and
 * zero groups were ever published. Use the channels extension instead
 * (`ChannelBuilder`, `ValidateChannel`, `VerifyChannelSignatures`). Retained for
 * backward compatibility and dp1-go parity; scheduled for removal in the next major.
 */
export function VerifyPlaylistGroupSignatures(raw: Raw) {
  return VerifyMultiSignaturesJSON(raw);
}
export function VerifyChannelSignatures(raw: Raw, policy?: VerifyPolicy) {
  return VerifyMultiSignaturesJSON(raw, policy);
}

export const signDP1Playlist = SignLegacyEd25519;
export const verifyPlaylistSignature = VerifyLegacyEd25519;

export async function verifyPlaylist(
  playlist: Record<string, unknown>,
  publicKey: Ed25519PublicKeyInput
) {
  if (!playlist || typeof playlist !== 'object') {
    throw new Error('playlist must be an object');
  }

  if (Array.isArray((playlist as { signatures?: unknown[] }).signatures)) {
    const verifyFn = VerifyPlaylistSignatures;
    const [ok] = verifyFn(stringifyDocument(playlist));
    return ok;
  }

  const legacySig = String((playlist as { signature?: unknown }).signature || '');
  if (!legacySig) {
    return false;
  }
  if (!publicKey) {
    return false;
  }

  const rawPlaylist = { ...playlist };
  delete rawPlaylist.signature;
  delete rawPlaylist.signatures;
  VerifyLegacyEd25519(stringifyDocument(rawPlaylist), legacySig, publicKey);
  return true;
}
