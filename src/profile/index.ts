/**
 * Core Profile (DP-1 core v1.2.0 `profile.md`, profileVersion 0.1.0): signing a profile, and
 * the acceptance rules a consumer applies to one it fetched for a referring Entity (§4.2–§4.4).
 *
 * Fetching `Entity.ref`, caching, and applying an accepted profile over the inline Entity
 * (§4.5) are the consumer's; this module decides only whether a given profile counts for a
 * given entry, and by whose signature.
 */
import type { Profile, ProfileSignature, ProfileSignatureRole } from '../build/types.js';
import { Profile as ValidateProfile } from '../validate/index.js';
import {
  RoleSubject,
  SignMulti,
  SignMultiAsync,
  VerifyMultiSignature,
  type AsyncSigner,
  type Signer,
} from '../sign/index.js';
import { isBytes, textOf } from '../bytes.js';
import { parseDateTime } from '../datetime.js';
import { stringifyDocument } from '../jcs/index.js';

type Raw = Uint8Array | string;

const didPkhEip155Prefix = 'did:pkh:eip155:';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Normalize an Entity `id` as profile.md §4.2 condition 3 compares it: a UUID lowercased.
 * Returns `undefined` for anything that is not a UUID — such an `id` is an opaque producer
 * label, not an identity, and never matches a profile.
 */
export function NormalizeID(id: unknown): string | undefined {
  if (typeof id !== 'string') return undefined;
  const lower = id.toLowerCase();
  return uuidPattern.test(lower) ? lower : undefined;
}

function toRaw(doc: Raw | Profile): Raw {
  return typeof doc === 'string' || isBytes(doc) ? doc : stringifyDocument(doc);
}

function parse(raw: Raw): unknown {
  return JSON.parse(textOf(raw));
}

/**
 * Compare two DIDs as profile.md §4.3 does: as strings, except that the address in a
 * `did:pkh:eip155` identifier is case-insensitive. Any other difference, including in the
 * chain id or the method, makes them different DIDs.
 */
export function SameDID(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  if (a === b) return true;
  if (!a.startsWith(didPkhEip155Prefix) || !b.startsWith(didPkhEip155Prefix)) return false;
  const cut = (d: string) => {
    const i = d.lastIndexOf(':');
    return [d.slice(0, i), d.slice(i + 1).toLowerCase()] as const;
  };
  const [pa, aa] = cut(a);
  const [pb, ab] = cut(b);
  return pa === pb && aa === ab;
}

/**
 * Sign a Profile per DP-1 §7.1.1 (JCS over the document without `signatures`, SHA-256 as
 * `payload_hash`) and return the signature object to append to `signatures`. Existing
 * signatures are outside the signed bytes, so a subject and a publisher sign the same payload.
 *
 * `role` is descriptive and grants nothing to a consumer (§5.1), but a signature that calls
 * itself `subject` from a key other than `entity.key` misstates who wrote it, so it is refused
 * here rather than published.
 */
export function SignProfile(
  profile: Raw | Profile,
  signer: Signer,
  role: ProfileSignatureRole,
  ts: string
): ProfileSignature {
  const raw = toRaw(profile);
  const sig = SignMulti(raw, signer, role, ts, 'profile') as ProfileSignature;
  if (role === RoleSubject) assertSubjectKey(entityKey(raw), sig.kid);
  return sig;
}

/**
 * {@link SignProfile} for a signer that returns a Promise, such as `NewEthereumWalletSigner`.
 * The payload and `entity.key` are read before the signer is called.
 */
export async function SignProfileAsync(
  profile: Raw | Profile,
  signer: Signer | AsyncSigner,
  role: ProfileSignatureRole,
  ts: string
): Promise<ProfileSignature> {
  const raw = toRaw(profile);
  const key = role === RoleSubject ? entityKey(raw) : undefined;
  const sig = (await SignMultiAsync(raw, signer, role, ts, 'profile')) as ProfileSignature;
  if (role === RoleSubject) assertSubjectKey(key, sig.kid);
  return sig;
}

function entityKey(raw: Raw): unknown {
  return (parse(raw) as { entity?: { key?: unknown } })?.entity?.key;
}

function assertSubjectKey(key: unknown, kid: string) {
  if (typeof key !== 'string' || !SameDID(kid, key)) {
    throw new Error(
      `dp1: a "subject" signature must come from the profile's entity.key; signer is ${kid}`
    );
  }
}

/**
 * The `kid`s of the profile's signatures that verify (§5.1). A signature that does not verify,
 * or uses an algorithm with no registered verifier, is ignored rather than failing the
 * profile: it confers nothing. The public key comes from the `kid` itself (`did:key` for
 * ed25519, `did:pkh:eip155` recovery for eip191), never from the profile's host.
 */
export function VerifiedProfileSigners(profile: Raw | Profile): string[] {
  let raw: Raw;
  let doc: { signatures?: unknown };
  try {
    raw = toRaw(profile);
    doc = parse(raw) as { signatures?: unknown };
  } catch {
    // No JSON form, or not UTF-8 JSON: there is nothing a signature could be over.
    return [];
  }
  if (!Array.isArray(doc?.signatures)) return [];
  const kids: string[] = [];
  for (const sig of doc.signatures as ProfileSignature[]) {
    try {
      VerifyMultiSignature(raw, sig);
      if (!kids.some(k => SameDID(k, sig.kid))) kids.push(sig.kid);
    } catch {
      // Ignored: a signature that does not verify confers nothing (§5.1).
    }
  }
  return kids;
}

/** Whose signature made a profile count for an entry (§4.3, in order of preference). */
export type ProfileTrust = 'subject' | 'publisher';

/** Why `AcceptProfile` refused a profile. The consumer shows the inline Entity in every case. */
export type ProfileRejection =
  /** The referring entry has no `id` (a UUID) and no legacy `key`; a consumer must not follow `ref` then (§4.1). */
  | 'entry-has-no-id'
  /** Not valid against `schemas/profile.json` (§4.2 condition 1). */
  | 'schema'
  /** No signature verifies (§4.2 condition 2). */
  | 'no-verified-signature'
  /** `entity.id` is not the referring entry's `id` (§4.2 condition 3). */
  | 'subject-mismatch'
  /** No verified signer is the entry's `key` or a trusted publisher (§4.2 condition 4, §4.3). */
  | 'no-counted-signer'
  /** `updated` is more than the allowed skew in the future (§4.4). */
  | 'updated-in-future';

export type AcceptProfileOptions = {
  /** The referring entry's `id`, a UUID: the person the profile has to be about. */
  entryId?: string | undefined;
  /**
   * The referring entry's `key`, when it declares one: a profile signed by it counts as the
   * subject's own. Without it only a trusted publisher counts.
   */
  entryKey?: string;
  /**
   * Signers the consumer has chosen to trust for profiles (§4.3). Signing the referring
   * document does not make a signer count; pass it here if the consumer trusts it.
   */
  trustedPublishers?: Iterable<string>;
  /** Clock for the `updated` check; defaults to now. */
  now?: Date;
  /** How far in the future `updated` may be, in milliseconds; defaults to 5 minutes (§4.4). */
  maxClockSkewMs?: number;
};

export type AcceptProfileResult =
  | {
      accepted: true;
      profile: Profile;
      /** `subject` when the entry's `key` signed, otherwise `publisher` (§4.3). */
      trust: ProfileTrust;
      /** The verified signer that counted: the entry's `key`, or the trusted publisher's. */
      signer: string;
      /** Every `kid` whose signature verified, counted or not. */
      verifiedSigners: string[];
    }
  | {
      accepted: false;
      reason: ProfileRejection;
      /** Every `kid` whose signature verified; empty when the profile was refused earlier. */
      verifiedSigners: string[];
    };

/**
 * Decide whether a fetched profile is accepted for the referring entry whose `id` is `entryId`
 * (profile.md §4.2): it validates, a signature verifies, `entity.id` is the entry's `id`, and
 * its signer counts — the entry's `key` when it has one, then a trusted publisher (§4.3). A
 * profile whose `updated` is more than five minutes ahead is refused too (§4.4's SHOULD).
 * `id` is compared as a lowercased UUID; slug and every other member are never compared.
 *
 * Legacy rule (to be dropped one release after Feral File republishes its documents with an
 * `id`): an entry with `entryKey` and no `entryId` — `ref` + `key` under Ref Manifest 1.4.0 —
 * is judged by the v1.2.0 conditions instead: `entity.key` must equal `entryKey`, and the
 * signer is that key or a trusted publisher. See `acceptLegacyKeyedEntry`.
 *
 * Never throws for a bad profile: a refusal is a result, and the consumer falls back to the
 * inline Entity (§4.1). Version ordering against a cached profile (§4.4) is left to the caller,
 * which holds the cache.
 */
export function AcceptProfile(
  profile: Raw | Profile,
  options: AcceptProfileOptions
): AcceptProfileResult {
  const entryId = NormalizeID(options.entryId);
  const entryKey =
    typeof options.entryKey === 'string' && options.entryKey !== '' ? options.entryKey : undefined;
  // Legacy covers an entry with no `id` at all. One whose `id` is not a UUID has an opaque
  // producer label, and a consumer must not follow `ref` on it (§4.1).
  const noID = options.entryId === undefined || options.entryId === null || options.entryId === '';
  const legacy = noID && entryKey !== undefined;
  if (entryId === undefined && !legacy)
    return { accepted: false, reason: 'entry-has-no-id', verifiedSigners: [] };

  let raw: Raw;
  let doc: Profile;
  try {
    raw = toRaw(profile);
    doc = parse(raw) as Profile;
    ValidateProfile(doc);
  } catch {
    return { accepted: false, reason: 'schema', verifiedSigners: [] };
  }

  const verifiedSigners = VerifiedProfileSigners(raw);
  if (verifiedSigners.length === 0)
    return { accepted: false, reason: 'no-verified-signature', verifiedSigners };

  // Condition 3: the profile is about the entry's person.
  if (
    legacy
      ? !acceptLegacyKeyedEntry(doc, entryKey as string)
      : NormalizeID(doc.entity.id) !== entryId
  )
    return { accepted: false, reason: 'subject-mismatch', verifiedSigners };

  const updated = parseDateTime(doc.updated);
  const limit = (options.now ?? new Date()).getTime() + (options.maxClockSkewMs ?? 300_000);
  if (!Number.isFinite(updated) || updated > limit)
    return { accepted: false, reason: 'updated-in-future', verifiedSigners };

  // Condition 4: the entry's key first, then a trusted publisher (§4.3).
  const bySubject =
    entryKey === undefined ? undefined : verifiedSigners.find(kid => SameDID(kid, entryKey));
  if (bySubject !== undefined)
    return {
      accepted: true,
      profile: structuredClone(doc),
      trust: 'subject',
      signer: bySubject,
      verifiedSigners,
    };

  const trusted = [...(options.trustedPublishers ?? [])];
  const byPublisher = verifiedSigners.find(kid => trusted.some(t => SameDID(kid, t)));
  if (byPublisher !== undefined)
    return {
      accepted: true,
      profile: structuredClone(doc),
      trust: 'publisher',
      signer: byPublisher,
      verifiedSigners,
    };

  return { accepted: false, reason: 'no-counted-signer', verifiedSigners };
}

/**
 * LEGACY (profile.md v0.1.0 §4.2 condition 3; drop once no published entry has `ref` and
 * `key` without `id`): the profile is about an entry that names only a `key` when
 * `entity.key` is that key.
 */
function acceptLegacyKeyedEntry(doc: Profile, entryKey: string): boolean {
  return typeof doc.entity.key === 'string' && SameDID(doc.entity.key, entryKey);
}
