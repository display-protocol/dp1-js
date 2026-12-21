import { nowIso, resolve } from './helpers.js';
import type { Builder } from './helpers.js';
import type { DPVersionString, Entity, Profile, ProfileSubject } from './types.js';
import { Profile as ValidateProfile } from '../validate/index.js';

/** The Profile specification version this SDK writes (core `profile.md` §8). */
export const ProfileVersion = '0.1.0';

/**
 * Builds an unsigned Profile (core `profile.md`): one person or organization, described once
 * and pointed to by `Entity.ref`. Sign the result with `SignProfile` — the subject with the
 * key in `entity.key` (a subject signature needs one), or a publisher with its own. A publisher
 * signing does not remove `entity.key`: it is the person's key whichever party signs.
 *
 * The entity is the core Entity with `id` (a UUID) required and without `role` or `ref`; `build()`
 * refuses anything else rather than dropping it, so a caller never signs a profile that says
 * less than it passed in.
 */
export class ProfileBuilder {
  private doc: { profileVersion?: string; updated?: string; entity?: Entity | ProfileSubject } = {};

  profileVersion(value: string) {
    this.doc.profileVersion = value;
    return this;
  }

  /** RFC 3339 date-time this version was written. Defaults to now. */
  updated(value: string) {
    this.doc.updated = value;
    return this;
  }

  entity(value: ProfileSubject | Entity | Builder<Entity>) {
    this.doc.entity = resolve(value as Entity | Builder<Entity>);
    return this;
  }

  build(): Profile {
    const out: Profile = {
      profileVersion: String(this.doc.profileVersion ?? ProfileVersion) as DPVersionString,
      updated: this.doc.updated ?? nowIso(),
      entity: (this.doc.entity ?? { name: '' }) as ProfileSubject,
    };
    ValidateProfile(out, { requireSignatures: false });
    return structuredClone(out);
  }
}
