import * as errors from './errors.js';
export { errors };
export {
  CodedError,
  ErrorCode,
  ErrValidation,
  ErrSigInvalid,
  ErrUnsupportedAlg,
  ErrNoSignatures,
  ErrNoLegacySignature,
  ErrNoTrustedKeys,
  withCode,
  codeFromValidation,
} from './errors.js';
export { transform as JcsTransform } from './jcs/index.js';
import * as validate from './validate/index.js';
import type { RequireSignaturesOptions } from './validate/index.js';
import { parsePlaylist } from './playlist/index.js';
import { PlaylistByFields } from './validate/playlist-by-fields.js';
import { textOf } from './bytes.js';
export * from './sign/index.js';
export {
  parsePlaylist,
  clonePlaylist,
  PlaylistDocument,
  HydrateDynamicQueryString,
  PlaylistItemsFromDynamicQuery,
  clonePlaylistWithDynamicQuery,
  ResolveDynamicQuery,
  ProfileHTTPSJSONV1,
  ProfileGraphQLV1,
  ErrDynamicQueryUnknownProfile,
  ErrDynamicQueryHydration,
  ErrDynamicQueryRequest,
  ErrDynamicQueryHTTP,
  ErrDynamicQueryResponse,
  ErrDynamicQueryItemInvalid,
  ErrDynamicQueryEndpointPolicy,
} from './playlist/index.js';
export { PlaylistByFields as ValidatePlaylistByFields } from './validate/playlist-by-fields.js';
export type { DynamicQueryOptions } from './playlist/index.js';
export {
  parseDisplayAt,
  parseDisplayAtNanoseconds,
  computeActiveSet,
  nextDisplayAt,
} from './playlist/schedule.js';
export type { Playlist, PlaylistItem } from './types.js';
export { parsePlaylistGroup, PlaylistGroupDocument } from './playlistgroup/index.js';
export { parseRefManifest, RefManifestDocument } from './refmanifest/index.js';
export * from './merge/index.js';
export * from './extension/channels/index.js';
export { parseEntity, EntityDocument } from './extension/identity/index.js';
export {
  parsePlaylistsExtension,
  PlaylistsExtensionDocument,
} from './extension/playlists/index.js';
export {
  ContentRatingGeneral,
  ContentRatingMature,
  isKnownContentRating,
  ValidateContentRatingExtensionFragment,
  ValidatePlaylistItemWithContentRatingExtension,
  ValidatePlaylistItemWithPlaylistsAndContentRatingExtensions,
  ValidatePlaylistWithContentRatingExtension,
  ValidatePlaylistWithPlaylistsAndContentRatingExtensions,
} from './extension/content-rating/index.js';
export {
  Playlist as ValidatePlaylist,
  PlaylistGroup as ValidatePlaylistGroup,
  ChannelsExtension as ValidateChannel,
  PlaylistWithPlaylistsExtension as ValidatePlaylistWithPlaylistsExtension,
  PlaylistItem as ValidatePlaylistItem,
  PlaylistItemWithPlaylistsExtension as ValidatePlaylistItemWithPlaylistsExtension,
  PlaylistsExtensionFragment as ValidatePlaylistsExtensionFragment,
  RefManifest as ValidateRefManifest,
  Profile as ValidateProfile,
  ProfileSubject as ValidateProfileSubject,
  Note as ValidateNote,
  Entity as ValidateEntity,
  DynamicQuery as ValidateDynamicQuery,
  ResponseMapping as ValidateResponseMapping,
  DisplayPrefs as ValidateDisplayPrefs,
  DisplayControls as ValidateDisplayControls,
  ReproBlock as ValidateReproBlock,
  ProvenanceBlock as ValidateProvenanceBlock,
  Contract as ValidateContract,
  Dependency as ValidateDependency,
  ReproFrameHash as ValidateReproFrameHash,
  ReproEngineVersion as ValidateReproEngineVersion,
  Thumbnail as ValidateThumbnail,
  Artist as ValidateArtist,
  Biography as ValidateBiography,
  Link as ValidateLink,
  Satellite as ValidateSatellite,
  Metadata as ValidateMetadata,
  Medium as ValidateMedium,
  LocalizedMetadata as ValidateLocalizedMetadata,
  Controls as ValidateControls,
  SafetyControls as ValidateSafetyControls,
} from './validate/index.js';
export type { RequireSignaturesOptions, ValidatePlaylistOptions } from './validate/index.js';

// Leaf builders (avoid `export *` from build/types to prevent Playlist type collisions).
export {
  NoteBuilder,
  EntityBuilder,
  DisplayPrefsBuilder,
  DisplayControlsBuilder,
  MouseInteractionBuilder,
  InteractionBuilder,
  ProvenanceBuilder,
  ContractBuilder,
  DependencyBuilder,
  ReproBuilder,
  EngineVersionBuilder,
  FrameHashBuilder,
  DynamicQueryBuilder,
  ResponseMappingBuilder,
  ThumbnailBuilder,
  ArtistBuilder,
  MediumBuilder,
  MetadataBuilder,
  LocalizedMetadataBuilder,
  SafetyControlsBuilder,
  ControlsBuilder,
  PlaylistItemBuilder,
  PlaylistBuilder,
  PlaylistGroupBuilder,
  ChannelBuilder,
  RefManifestBuilder,
  ProfileBuilder,
  ProfileVersion,
  resolve,
  nowIso,
  generateId,
  slugify,
} from './build/index.js';
export type {
  Note,
  Entity,
  EntityRole,
  DisplayPrefs,
  DisplayControls,
  DisplayScaling,
  ImageRendering,
  Margin,
  InteractionPrefs,
  MouseInteraction,
  ProvenanceBlock,
  ProvenanceType,
  Contract,
  Dependency,
  Chain,
  ChainIDString,
  TokenStandard,
  ReproBlock,
  ReproEngineVersion,
  ReproFrameHash,
  DynamicQuery,
  DynamicQueryProfile,
  ResponseMapping,
  Thumbnail,
  Artist,
  Biography,
  Link,
  LinkType,
  Satellite,
  Rendition,
  Metadata,
  Medium,
  MediumType,
  LocalizedMetadata,
  LocalizedMetadataOverride,
  Controls,
  SafetyControls,
  Permission,
  LicenseMode,
  Builder,
  Defaults,
  Channel,
  ChannelSignature,
  ChannelSignatureRole,
  PlaylistGroup,
  RefManifest,
  Profile,
  ProfileSignature,
  ProfileSignatureRole,
  ProfileSubject,
  // The DP-1 field-by-field document types, which the builders return. `Playlist` and
  // `PlaylistItem` above stay the open shapes they have always been.
  Playlist as DP1Playlist,
  PlaylistItem as DP1PlaylistItem,
  Signature,
  SignatureAlg,
  SignatureRole,
  DPVersionString,
} from './build/index.js';
export {
  SameDID,
  NormalizeID,
  SignProfile,
  SignProfileAsync,
  VerifiedProfileSigners,
  AcceptProfile,
} from './profile/index.js';
export type {
  ProfileTrust,
  ProfileRejection,
  AcceptProfileOptions,
  AcceptProfileResult,
} from './profile/index.js';

export const SchemaHooks = {
  PlaylistCoreSchemaValidate: validate.Playlist,
  PlaylistWithPlaylistsExtensionSchemaValidate: validate.PlaylistWithPlaylistsExtension,
  /** @deprecated Playlist-Group was removed from the DP-1 spec (display-protocol/dp1#41). */
  PlaylistGroupSchemaValidate: validate.PlaylistGroup,
  RefManifestSchemaValidate: validate.RefManifest,
  ChannelExtensionSchemaValidate: validate.ChannelsExtension,
  ProfileSchemaValidate: validate.Profile,
};

function collectErrorDetails(err: unknown) {
  if (err && typeof err === 'object') {
    const details = (err as { details?: unknown }).details;
    if (Array.isArray(details)) {
      return details.flatMap(detail => {
        if (detail && typeof detail === 'object') {
          const path = String((detail as { path?: unknown }).path ?? '/');
          const message = String((detail as { message?: unknown }).message ?? '');
          return [{ path, message: message || 'validation failed' }];
        }
        const message = String(detail);
        return [{ path: '/', message }];
      });
    }
  }
  if (err instanceof Error) {
    return [{ path: '/', message: err.message }];
  }
  const message = String(err);
  return message ? [{ path: '/', message }] : [];
}

export function parseDP1Playlist(
  input: Parameters<typeof parsePlaylist>[0],
  options?: RequireSignaturesOptions
) {
  try {
    const playlist = parsePlaylist(input, options);
    return { playlist, error: null };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      playlist: null,
      error: {
        message,
        details: collectErrorDetails(err),
      },
    };
  }
}

function decodeJSON(data: Uint8Array | string, label: string) {
  try {
    return JSON.parse(textOf(data));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`dp1: decode ${label}: ${message}`);
  }
}

function assertObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`dp1: decode ${label}: expected object`);
  return value as Record<string, unknown>;
}

function assertString(value: unknown, field: string, label: string) {
  if (typeof value !== 'string')
    throw new Error(`dp1: decode ${label}: field ${field} must be string`);
}

function assertArray(value: unknown, field: string, label: string) {
  if (!Array.isArray(value)) throw new Error(`dp1: decode ${label}: field ${field} must be array`);
}

export function ParseAndValidatePlaylist(data: Uint8Array | string) {
  try {
    PlaylistByFields(data);
  } catch (err) {
    throw errors.codeFromValidation(errors.ErrorCode.PlaylistInvalid, err) ?? err;
  }
  const doc = assertObject(decodeJSON(data, 'playlist'), 'playlist');
  assertString(doc.dpVersion, 'dpVersion', 'playlist');
  assertString(doc.title, 'title', 'playlist');
  assertArray(doc.items, 'items', 'playlist');
  for (const item of doc.items as unknown[]) {
    const it = assertObject(item, 'playlist');
    assertString(it.source, 'items.source', 'playlist');
  }
  return doc;
}

export function ParseAndValidatePlaylistWithPlaylistsExtension(data: Uint8Array | string) {
  try {
    SchemaHooks.PlaylistWithPlaylistsExtensionSchemaValidate(data);
  } catch (err) {
    throw errors.codeFromValidation(errors.ErrorCode.PlaylistInvalid, err) ?? err;
  }
  const doc = assertObject(decodeJSON(data, 'playlist'), 'playlist');
  assertString(doc.dpVersion, 'dpVersion', 'playlist');
  assertString(doc.title, 'title', 'playlist');
  assertArray(doc.items, 'items', 'playlist');
  return doc;
}

/**
 * @deprecated The DP-1 spec removed the Playlist-Group (Exhibition) object
 * (display-protocol/dp1#41): channels superseded it before it saw production use, and
 * zero groups were ever published. Use the channels extension instead
 * (`ChannelBuilder`, `ValidateChannel`, `VerifyChannelSignatures`). Retained for
 * backward compatibility and dp1-go parity; scheduled for removal in the next major.
 */
export function ParseAndValidatePlaylistGroup(data: Uint8Array | string) {
  try {
    SchemaHooks.PlaylistGroupSchemaValidate(data);
  } catch (err) {
    throw errors.codeFromValidation(errors.ErrorCode.PlaylistGroupInvalid, err) ?? err;
  }
  const doc = assertObject(decodeJSON(data, 'playlist-group'), 'playlist-group');
  assertString(doc.id, 'id', 'playlist-group');
  assertString(doc.title, 'title', 'playlist-group');
  assertArray(doc.playlists, 'playlists', 'playlist-group');
  assertString(doc.created, 'created', 'playlist-group');
  return doc;
}

export function ParseAndValidateRefManifest(data: Uint8Array | string) {
  try {
    SchemaHooks.RefManifestSchemaValidate(data);
  } catch (err) {
    throw errors.codeFromValidation(errors.ErrorCode.RefManifestInvalid, err) ?? err;
  }
  const doc = assertObject(decodeJSON(data, 'ref manifest'), 'ref manifest');
  assertString(doc.refVersion, 'refVersion', 'ref manifest');
  assertString(doc.id, 'id', 'ref manifest');
  assertString(doc.created, 'created', 'ref manifest');
  assertString(doc.locale, 'locale', 'ref manifest');
  return doc;
}

export function ParseAndValidateChannel(data: Uint8Array | string) {
  try {
    SchemaHooks.ChannelExtensionSchemaValidate(data);
  } catch (err) {
    throw errors.codeFromValidation(errors.ErrorCode.ChannelInvalid, err) ?? err;
  }
  const doc = assertObject(decodeJSON(data, 'channel'), 'channel');
  assertString(doc.id, 'id', 'channel');
  assertString(doc.slug, 'slug', 'channel');
  assertString(doc.title, 'title', 'channel');
  assertString(doc.version, 'version', 'channel');
  assertString(doc.created, 'created', 'channel');
  assertArray(doc.playlists, 'playlists', 'channel');
  return doc;
}

/**
 * Schema-validate a signed Profile (core `profile.md`) and return it. Schema only: whether
 * it counts for a referring entry is `AcceptProfile`'s question.
 */
export function ParseAndValidateProfile(data: Uint8Array | string) {
  try {
    SchemaHooks.ProfileSchemaValidate(data);
  } catch (err) {
    throw errors.codeFromValidation(errors.ErrorCode.ProfileInvalid, err) ?? err;
  }
  const doc = assertObject(decodeJSON(data, 'profile'), 'profile');
  assertString(doc.profileVersion, 'profileVersion', 'profile');
  assertString(doc.updated, 'updated', 'profile');
  assertObject(doc.entity, 'profile');
  assertArray(doc.signatures, 'signatures', 'profile');
  return doc;
}

export { ParseChainID, ContractNetwork, TokenKey, CheckChainIDs } from './playlist/network.js';
export type { ChainID, ChainIDFinding, ContractLike } from './playlist/network.js';

// SemVer 2.0.0: numeric identifiers carry no leading zero, and no identifier is empty.
const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-z-][0-9a-z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-z-][0-9a-z-]*))*)?(?:\+[0-9a-z-]+(?:\.[0-9a-z-]+)*)?$/i;

export function ParseDPVersion(s: string) {
  if (typeof s !== 'string') throw new Error('dp1: invalid semver');
  const match = semver.exec(s);
  if (!match) throw new Error('dp1: invalid semver');
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), raw: s };
}

type VersionLike = { major?: number; raw?: string } | null | undefined;

export function WarnMajorMismatch(document: VersionLike, wantMajor: number) {
  if (!document) return null;
  if (document.major !== wantMajor)
    throw new Error(
      `dp1: major version mismatch: document ${document.raw}, want major ${wantMajor}`
    );
  return null;
}
