/**
 * Schema validation against precompiled (Ajv standalone) validators.
 *
 * The validators in `./generated/validators.js` are built from `src/schema/*.json` by
 * `scripts/generate-validators.mjs`. Nothing here compiles a schema at runtime, so
 * validation works in browsers, on Cloudflare Workers and on any other runtime that forbids
 * dynamic code generation. Add a schema or a `$defs` entry point by
 * editing the manifest in that script, never by hand-editing the generated files.
 */
import * as validators from './generated/validators.js';
import type { StandaloneValidator } from './generated/validators.js';
import { ErrValidation } from '../errors.js';
import { isBytes, textOf } from '../bytes.js';

export type RequireSignaturesOptions = {
  /**
   * When true (default), the document must include `signatures` or legacy `signature`
   * per the DP-1 schema. Set false to schema-validate unsigned drafts.
   */
  requireSignatures?: boolean;
};

/** @deprecated Prefer `RequireSignaturesOptions`. */
export type ValidatePlaylistOptions = RequireSignaturesOptions;

function validationError(
  message: string,
  details: Array<{ path: string; message: string }>,
  cause?: unknown
) {
  return Object.assign(new Error(message), {
    cause: cause ?? ErrValidation,
    details,
  });
}

function formatAjvErrors(validator: StandaloneValidator) {
  return (validator.errors ?? []).map(err => {
    const path = err.instancePath || '/';
    const message = err.message ?? 'validation failed';
    return { path, message };
  });
}

function parseInput(data: Uint8Array | string | unknown): unknown {
  if (typeof data === 'string' || isBytes(data)) {
    try {
      return JSON.parse(textOf(data));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw validationError(`${ErrValidation.message}: json: ${message}`, [{ path: '/', message }]);
    }
  }
  return data;
}

/**
 * The first number that did not survive parsing, or `undefined`:
 *
 * - one with no finite value. JSON Schema has no such number (`1e400` parses as `Infinity`), and
 *   writing it back out turns it into `null`;
 * - a `provenance.contract.seriesId` past the exact integer range. It has already been rounded to
 *   another series' id, which is why spec §6 has such an id written as a string.
 *
 * `at` places a fragment (a bare contract or provenance block) where it sits in a document.
 */
function inexactNumber(root: unknown, at: string): { path: string; message: string } | undefined {
  // A worklist, not recursion: a deeply nested document must not overflow the stack.
  const pending: Array<[unknown, string]> = [[root, '']];
  // An object is visited once per role, not once: the same object can sit at `provenance`,
  // `provenance/contract` and elsewhere, and only the contract position checks `seriesId`.
  const seen = new Map<number, Set<object>>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [value, path] = next;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return { path: path || '/', message: 'must be a finite number' };
      if (!Number.isSafeInteger(value) && `${at}${path}`.endsWith('/provenance/contract/seriesId'))
        return { path: path || '/', message: 'is too large for a number; send it as a string' };
    }
    if (!value || typeof value !== 'object') continue;
    const where = `${at}${path}`;
    const role = where.endsWith('/provenance/contract') ? 2 : where.endsWith('/provenance') ? 1 : 0;
    const visited = seen.get(role) ?? new Set<object>();
    seen.set(role, visited);
    if (visited.has(value)) continue;
    visited.add(value);
    for (const [key, child] of Object.entries(value)) pending.push([child, `${path}/${key}`]);
  }
  return undefined;
}

function validate(validator: StandaloneValidator, data: Uint8Array | string | unknown, at = '') {
  const doc = parseInput(data);
  const inexact = inexactNumber(doc, at);
  if (inexact)
    throw validationError(`${ErrValidation.message}: ${inexact.path} ${inexact.message}`, [
      inexact,
    ]);
  if (!validator(doc)) throw validationError(ErrValidation.message, formatAjvErrors(validator));
}

/**
 * Pick the signed or unsigned variant of a document schema. The `-unsigned` variants are
 * precompiled clones with the top-level signature `anyOf` removed; see the generator.
 */
function validateSignedDocument(
  signed: StandaloneValidator,
  unsigned: StandaloneValidator,
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  const requireSignatures = options?.requireSignatures !== false;
  validate(requireSignatures ? signed : unsigned, data);
}

/**
 * Validate a playlist JSON document against the core DP-1 playlist schema.
 * Defaults to requiring signatures; pass `{ requireSignatures: false }` for unsigned drafts.
 */
export function Playlist(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(validators.playlist, validators.playlistUnsigned, data, options);
}

/**
 * Validate a playlist-group JSON document against the core schema.
 * Defaults to requiring signatures; pass `{ requireSignatures: false }` for unsigned drafts.
 *
 * @deprecated The DP-1 spec removed the Playlist-Group (Exhibition) object
 * (display-protocol/dp1#41): channels superseded it before it saw production use, and
 * zero groups were ever published. Use the channels extension instead
 * (`ChannelBuilder`, `ValidateChannel`, `VerifyChannelSignatures`). Retained for
 * backward compatibility and dp1-go parity; scheduled for removal in the next major.
 */
export function PlaylistGroup(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(validators.playlistGroup, validators.playlistGroupUnsigned, data, options);
}

/**
 * Validate a channel extension JSON document.
 * Defaults to requiring signatures; pass `{ requireSignatures: false }` for unsigned drafts.
 */
export function ChannelsExtension(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(validators.channel, validators.channelUnsigned, data, options);
}

export function PlaylistWithPlaylistsExtension(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(
    validators.playlistWithExt,
    validators.playlistWithExtUnsigned,
    data,
    options
  );
}

/**
 * Validate a playlist against the core schema plus the draft content-rating extension
 * fragment (per-item `contentRating` / `contentReasons`).
 * Defaults to requiring signatures; pass `{ requireSignatures: false }` for unsigned drafts.
 */
export function PlaylistWithContentRatingExtension(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(
    validators.playlistWithCrExt,
    validators.playlistWithCrExtUnsigned,
    data,
    options
  );
}

/**
 * Validate a playlist against the playlists extension (core bundle + playlists overlay)
 * plus the draft content-rating extension fragment, in one combined schema.
 * Defaults to requiring signatures; pass `{ requireSignatures: false }` for unsigned drafts.
 */
export function PlaylistWithPlaylistsAndContentRatingExtensions(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(
    validators.playlistWithPlaylistsAndCrExt,
    validators.playlistWithPlaylistsAndCrExtUnsigned,
    data,
    options
  );
}
/**
 * Validate a Profile document (core `profile.md`, `schemas/profile.json`). Schema only: the
 * acceptance rules of profile.md §4.2 — a verifying signature, the entry's `id` matching, a
 * signer that counts (the entry's `key` or a trusted publisher) — are prose, checked by
 * `AcceptProfile`. Defaults to requiring `signatures`; pass `{ requireSignatures: false }` for an
 * unsigned draft.
 */
export function Profile(
  data: Uint8Array | string | unknown,
  options?: RequireSignaturesOptions
): void {
  validateSignedDocument(validators.profile, validators.profileUnsigned, data, options);
}
/** The Profile's `entity`: the core Entity with `id` (a UUID) required and without `role` or `ref`. */
export const ProfileSubject = (data: Uint8Array | string | unknown) =>
  validate(validators.profileSubject, data);
export const RefManifest = (data: Uint8Array | string | unknown) =>
  validate(validators.refManifest, data);
export const PlaylistsExtensionFragment = (data: Uint8Array | string | unknown) =>
  validate(validators.playlistsExt, data);
export const PlaylistItem = (data: Uint8Array | string | unknown) =>
  validate(validators.playlistItem, data);
export const parsePlaylistItem = PlaylistItem;
/**
 * Core PlaylistItem + the playlists-extension overlay (note / displayAt / inlineManifest / renditions).
 * Used by dynamicQuery.
 *
 * The overlay is a single `$defs/PlaylistItemExtension` shared with the playlist-level
 * composed schema, so both validation paths enforce the same per-item fields.
 */
export const PlaylistItemWithPlaylistsExtension = (data: Uint8Array | string | unknown) =>
  validate(validators.playlistItemWithExt, data);

/** Core PlaylistItem + the draft content-rating extension fragment. */
export const PlaylistItemWithContentRatingExtension = (data: Uint8Array | string | unknown) =>
  validate(validators.playlistItemWithCrExt, data);
/** PlaylistItem + the playlists-extension overlay + the draft content-rating fragment. */
export const PlaylistItemWithPlaylistsAndContentRatingExtensions = (
  data: Uint8Array | string | unknown
) => validate(validators.playlistItemWithPlaylistsAndCrExt, data);
/** Items-only fragment: validates `contentRating` / `contentReasons` alone. */
export const ContentRatingExtensionFragment = (data: Uint8Array | string | unknown) =>
  validate(validators.contentRatingExt, data);

// --- Leaf / $defs validators (schema-only; used by builders) ---

export const Note = (data: Uint8Array | string | unknown) => validate(validators.note, data);
export const Entity = (data: Uint8Array | string | unknown) => validate(validators.entity, data);
export const DynamicQuery = (data: Uint8Array | string | unknown) =>
  validate(validators.dynamicQuery, data);
export const ResponseMapping = (data: Uint8Array | string | unknown) =>
  validate(validators.responseMapping, data);
export const Satellite = (data: Uint8Array | string | unknown) =>
  validate(validators.satellite, data);

export const DisplayPrefs = (data: Uint8Array | string | unknown) =>
  validate(validators.displayPrefs, data);
export const ReproBlock = (data: Uint8Array | string | unknown) =>
  validate(validators.reproBlock, data);
export const ProvenanceBlock = (data: Uint8Array | string | unknown) =>
  validate(validators.provenanceBlock, data, '/provenance');
/** Nested contract object under ProvenanceBlock (not a top-level $def). */
export const Contract = (data: Uint8Array | string | unknown) =>
  validate(validators.contract, data, '/provenance/contract');
/** Nested dependency item under ProvenanceBlock.dependencies. */
export const Dependency = (data: Uint8Array | string | unknown) =>
  validate(validators.dependency, data);
export const ReproFrameHash = (data: Uint8Array | string | unknown) =>
  validate(validators.reproFrameHash, data);
export const ReproEngineVersion = (data: Uint8Array | string | unknown) =>
  validate(validators.reproEngineVersion, data);

export const Thumbnail = (data: Uint8Array | string | unknown) =>
  validate(validators.thumbnail, data);
export const Artist = (data: Uint8Array | string | unknown) => validate(validators.artist, data);
export const Biography = (data: Uint8Array | string | unknown) =>
  validate(validators.biography, data);
export const Link = (data: Uint8Array | string | unknown) => validate(validators.link, data);
export const Metadata = (data: Uint8Array | string | unknown) =>
  validate(validators.metadata, data);
export const Medium = (data: Uint8Array | string | unknown) => validate(validators.medium, data);
/** Localized text overrides under `i18n` (title / description / creditLine only). */
export const LocalizedMetadata = (data: Uint8Array | string | unknown) =>
  validate(validators.localizedMetadata, data);
export const Controls = (data: Uint8Array | string | unknown) =>
  validate(validators.controls, data);
export const DisplayControls = (data: Uint8Array | string | unknown) =>
  validate(validators.displayControls, data);
export const SafetyControls = (data: Uint8Array | string | unknown) =>
  validate(validators.safetyControls, data);
