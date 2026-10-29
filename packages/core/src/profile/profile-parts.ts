/**
 * Parts of a style profile: a profile cut down to the parts a user chose to export or import,
 * with only the files those parts still use, and the library's skin a profile names.
 */

import type { SkinInfo } from '../api-library.ts';
import { copyData } from '../field-checks.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { layoutAssetHashes } from './check-profile.ts';
import { PROFILE_PARTS } from './profile.ts';
import type { Profile, ProfilePart, ProfileParts } from './profile.ts';

/**
 * `profile` with only those of `parts` it has, and only the files they still use (a copy that
 * shares nothing with it). The result passes `checkProfile` when `profile` does.
 */
export function profileWithParts(
  profile: Readonly<Profile>,
  parts: readonly ProfilePart[],
  registry: StyleRegistry = BUILTIN_STYLES,
): Profile {
  const kept: ProfileParts = {};
  for (const part of PROFILE_PARTS) {
    if (parts.includes(part) && Object.hasOwn(profile.parts, part)) {
      (kept as Record<string, unknown>)[part] = copyData(profile.parts[part]);
    }
  }
  const used = layoutAssetHashes(kept.layout, registry);
  return {
    format: profile.format,
    version: profile.version,
    manifest: { ...profile.manifest },
    parts: kept,
    assets: profile.assets.filter((asset) => used.has(asset.sha256)).map((asset) => ({ ...asset })),
  };
}

/**
 * The skin of `skins` (the library's) a profile's skin part names: the first of that name, or
 * else the first of that name in another case; null when there is none.
 */
export function skinByName<T extends Pick<SkinInfo, 'id' | 'name'>>(
  skins: readonly T[],
  name: string,
): T | null {
  const folded = name.toLowerCase();
  return (
    skins.find((skin) => skin.name === name) ??
    skins.find((skin) => skin.name.toLowerCase() === folded) ??
    null
  );
}
