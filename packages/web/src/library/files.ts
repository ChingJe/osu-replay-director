/**
 * `ord://` URLs of library files, and case-insensitive file lookup through the
 * manifests the main process sends. File names in `.osu` and `skin.ini` files
 * often differ in case from the files on disk, so names are always looked up
 * in a manifest first and fetched by the actual path found there.
 */

import { ordUrl } from '@ord/core';
import type { BeatmapSetManifest, FileIndex, SkinManifest } from '@ord/core';

/**
 * URL of a file of a beatmap set. `actualPath` must be a value of the set's
 * manifest (the real file name), not a name taken from a `.osu` file; use
 * {@link beatmapSetFileUrlByName} for the latter.
 */
export function beatmapSetFileUrl(setId: string, actualPath: string): string {
  return ordUrl('beatmapset', setId, actualPath);
}

/**
 * URL of a file of a skin. `actualPath` must be a value of the skin's
 * manifest. Built-in skins are served from their own host.
 */
export function skinFileUrl(skinId: string, actualPath: string): string {
  return ordUrl('skin', skinId, actualPath);
}

/**
 * Normalises a file reference to the key format of a {@link FileIndex}:
 * `/` separators, no leading `./`, Unicode NFC and lower case. This must be
 * the rule the main process builds the index with: names may arrive
 * decomposed (macOS stores them so) and in any case.
 */
export function fileIndexKey(name: string): string {
  return name
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/+)+/, '')
    .normalize('NFC')
    .toLowerCase();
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

/** URL of a skin file referenced by name (any case), or null when the skin lacks it. */
export function skinFileUrlByName(manifest: SkinManifest, name: string): string | null {
  const actual = lookupFile(manifest.files, name);
  return actual === null ? null : skinFileUrl(manifest.id, actual);
}
