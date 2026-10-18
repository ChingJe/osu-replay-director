/**
 * `ord://` URLs of library files, and case-insensitive file lookup through the
 * manifests the main process sends. File names in `.osu` and `skin.ini` files
 * often differ in case from the files on disk, so names are always looked up
 * in a manifest first and fetched by the actual path found there.
 */

import { fileIndexKey, ordUrl } from '@ord/core';
import type { BeatmapSetManifest, FileIndex } from '@ord/core';

/**
 * URL of a file of a beatmap set (`setId` is its library id). `actualPath` must be a value of the set's
 * manifest (the real file name), not a name taken from a `.osu` file; use
 * {@link beatmapSetFileUrlByName} for the latter.
 */
export function beatmapSetFileUrl(setId: string, actualPath: string): string {
  return ordUrl('songs', setId, actualPath);
}

/**
 * URL of a file of a skin (`skinId` is its library id, built-in or not).
 * `actualPath` must be a value of the skin's manifest.
 */
export function skinFileUrl(skinId: string, actualPath: string): string {
  return ordUrl('skins', skinId, actualPath);
}

/**
 * Case-insensitive lookup of a file name in a manifest's index. Returns the
 * actual relative path, or null when there is no such file.
 */
export function lookupFile(files: FileIndex, name: string): string | null {
  const key = fileIndexKey(name);
  // Own properties only: names such as "constructor" must not hit the prototype.
  return Object.hasOwn(files, key) ? (files[key] ?? null) : null;
}

/** URL of a beatmap set file referenced by name (any case), or null when the set lacks it. */
export function beatmapSetFileUrlByName(manifest: BeatmapSetManifest, name: string): string | null {
  const actual = lookupFile(manifest.files, name);
  return actual === null ? null : beatmapSetFileUrl(manifest.id, actual);
}
