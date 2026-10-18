/**
 * `ord://` URLs of library files, and case-insensitive file lookup through the
 * manifests the main process sends. File names in `.osu` and `skin.ini` files
 * often differ in case from the files on disk, so names are always looked up
 * in a manifest first and fetched by the actual path found there.
 */

import type { BeatmapSetManifest, FileIndex, SkinManifest } from '@ord/core';

/** Prefix of the id of a skin that ships with the application. */
const BUILTIN_SKIN_PREFIX = 'builtin:';

/**
 * Encodes a `/`-separated relative file path segment by segment, so that
 * spaces, brackets, `#`, `?`, `%` and non-ASCII characters survive while the
 * separators stay.
 */
export function encodeFilePath(relativePath: string): string {
  return relativePath.split('/').map(encodeURIComponent).join('/');
}

/**
 * URL of a file of a beatmap set. `actualPath` must be a value of the set's
 * manifest (the real file name), not a name taken from a `.osu` file; use
 * {@link beatmapSetFileUrlByName} for the latter.
 */
export function beatmapSetFileUrl(setId: string, actualPath: string): string {
  return `ord://library/songs/${encodeURIComponent(setId)}/${encodeFilePath(actualPath)}`;
}

/**
 * URL of a file of a skin. `actualPath` must be a value of the skin's
 * manifest. Built-in skins (`builtin:<name>`) are served from their own host.
 */
export function skinFileUrl(skinId: string, actualPath: string): string {
  if (skinId.startsWith(BUILTIN_SKIN_PREFIX)) {
    const name = skinId.slice(BUILTIN_SKIN_PREFIX.length);
    return `ord://builtin-skin/${encodeURIComponent(name)}/${encodeFilePath(actualPath)}`;
  }
  return `ord://library/skins/${encodeURIComponent(skinId)}/${encodeFilePath(actualPath)}`;
}

/**
 * Normalises a file reference to the key format of a {@link FileIndex}:
 * `/` separators, no leading `./`, lower case (the same rule the main
 * process uses to build the index).
 */
export function fileIndexKey(name: string): string {
  return name
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/+)+/, '')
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
