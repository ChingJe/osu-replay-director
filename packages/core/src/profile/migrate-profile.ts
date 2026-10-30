/**
 * Reading a profile's JSON (`profile.json` of an `.ordprofile` file, or a profile saved in the
 * library): the size is checked before it is parsed, a profile of an older format version is
 * migrated one version at a time, and the result must pass `checkProfile`. A profile of a newer
 * version is refused.
 */

import { isPlainObject } from '../field-checks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { checkProfile } from './check-profile.ts';
import { PROFILE_FORMAT, PROFILE_FORMAT_VERSION, PROFILE_LIMITS } from './profile.ts';
import type { Profile } from './profile.ts';

/** A migration's result: the profile of the next version, or why it cannot be one. */
type Migrated = { profile: Record<string, unknown> } | { error: string };

/**
 * Version 1 to 2: the skin part's gameplay look uses the beatmap's skin elements, as every
 * video did before the switch to ignore them existed. A gameplay look that is not an object is
 * left for `checkProfile` to report; one that already has the switch is not of version 1 and is
 * refused.
 */
function addIgnoreBeatmapSkin(profile: Record<string, unknown>): Migrated {
  const parts = profile.parts;
  if (!isPlainObject(parts) || !isPlainObject(parts.skin)) {
    return { profile: { ...profile, version: 2 } };
  }
  const gameplay = parts.skin.gameplay;
  if (!isPlainObject(gameplay)) return { profile: { ...profile, version: 2 } };
  if (Object.hasOwn(gameplay, 'ignoreBeatmapSkin')) {
    return { error: 'parts.skin.gameplay.ignoreBeatmapSkin is not a field of a version 1 profile' };
  }
  const skin = { ...parts.skin, gameplay: { ...gameplay, ignoreBeatmapSkin: false } };
  return { profile: { ...profile, version: 2, parts: { ...parts, skin } } };
}

/**
 * Version 2 to 3: a profile of version 2 has no thumbnail part, so it is only renumbered; one
 * that has the part is not of version 2 and is refused.
 */
function allowThumbnail(profile: Record<string, unknown>): Migrated {
  const parts = profile.parts;
  if (isPlainObject(parts) && Object.hasOwn(parts, 'thumb')) {
    return { error: 'parts.thumb is not a part of a version 2 profile' };
  }
  return { profile: { ...profile, version: 3 } };
}

/**
 * The migrations, by the version they read: `MIGRATIONS[n]` turns a profile of version `n` into
 * one of version `n + 1`, or says why it cannot. Each reads only its own version.
 */
const MIGRATIONS: Readonly<Record<number, (profile: Record<string, unknown>) => Migrated>> = {
  1: addIgnoreBeatmapSkin,
  2: allowThumbnail,
};

/**
 * `value` brought to the current format version, or why it cannot be: not a profile, made by a
 * newer version, of a version this one cannot read, or with a field its version did not have.
 * The result is not checked yet.
 */
export function migrateProfile(value: unknown): { profile: unknown } | { error: string } {
  if (!isPlainObject(value) || value.format !== PROFILE_FORMAT) {
    return { error: 'This is not an osu-replay-director profile.' };
  }
  let version = value.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { error: 'This profile has no format version this version can read.' };
  }
  if (version > PROFILE_FORMAT_VERSION) {
    return { error: 'This profile was made by a newer version of osu-replay-director.' };
  }
  let profile: Record<string, unknown> = value;
  while (version < PROFILE_FORMAT_VERSION) {
    const migrate = MIGRATIONS[version];
    if (migrate === undefined) {
      return { error: 'This profile has no format version this version can read.' };
    }
    const migrated = migrate(profile);
    if ('error' in migrated) return migrated;
    profile = migrated.profile;
    version += 1;
  }
  return { profile };
}

/** The length of `text` in UTF-8, bytes (a lone surrogate counts as the 3 bytes of U+FFFD). */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * The profile in `json`: at most `PROFILE_LIMITS.jsonBytes` bytes of UTF-8 (counted before it
 * is parsed), valid JSON, migrated (`migrateProfile`) and accepted by `checkProfile`.
 */
export function readProfileJson(
  json: string,
  registry: StyleRegistry = BUILTIN_STYLES,
): { profile: Profile } | { error: string } {
  // A UTF-8 character takes at least as many bytes as UTF-16 code units, so a text longer than
  // the limit in code units is too large without counting.
  if (json.length > PROFILE_LIMITS.jsonBytes || utf8Length(json) > PROFILE_LIMITS.jsonBytes) {
    return { error: `profile.json must be at most ${PROFILE_LIMITS.jsonBytes} bytes` };
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { error: 'profile.json is not valid JSON' };
  }
  const migrated = migrateProfile(value);
  if ('error' in migrated) return migrated;
  const problem = checkProfile(migrated.profile, registry);
  return problem === null ? { profile: migrated.profile as Profile } : { error: problem };
}
