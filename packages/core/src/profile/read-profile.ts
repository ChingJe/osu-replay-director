/**
 * Reading a profile's JSON (`profile.json` of an `.ordprofile` file, or a profile saved in the
 * library): the size is checked before it is parsed, only a profile of the current format
 * version is read, and it must pass `checkProfile`. A profile of any other version is refused.
 */

import { isPlainObject } from '../field-checks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { checkProfile } from './check-profile.ts';
import { PROFILE_FORMAT, PROFILE_FORMAT_VERSION, PROFILE_LIMITS } from './profile.ts';
import type { Profile } from './profile.ts';

/**
 * Why `value` is not a profile of the current format version, or null when it is one (it is not
 * checked further): not a profile, without a version, or made by another version.
 */
function versionProblem(value: unknown): string | null {
  if (!isPlainObject(value) || value.format !== PROFILE_FORMAT) {
    return 'This is not an osu-replay-director profile.';
  }
  const { version } = value;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return 'This profile has no format version this version can read.';
  }
  if (version !== PROFILE_FORMAT_VERSION) {
    return `This profile was made by another version (format ${version}); this version reads format ${PROFILE_FORMAT_VERSION}.`;
  }
  return null;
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
 * is parsed), valid JSON, of the current format version and accepted by `checkProfile`.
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
  const refused = versionProblem(value);
  if (refused !== null) return { error: refused };
  const problem = checkProfile(value, registry);
  return problem === null ? { profile: value as Profile } : { error: problem };
}
