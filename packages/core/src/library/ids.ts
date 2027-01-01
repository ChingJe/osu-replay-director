/** Library ids: the string that names a library item, and the lookups by it. */

import { LIBRARY_SOURCES } from '../api-library.ts';
import { LOCAL_SOURCES } from '../api-installs.ts';
import type { LocalSource } from '../api-installs.ts';
import type { LibraryRef, LibrarySource } from '../api-library.ts';

/** The library id of `ref`: `<source>:<id>`, for example `imported:My Song` or `builtin:clean`. */
export function formatLibraryId(ref: LibraryRef): string {
  return `${ref.source}:${ref.id}`;
}

/**
 * Splits a library id into source and id. The id is everything after the
 * first `:` and must not be empty. Null for anything else, including ids
 * without a known source prefix.
 */
export function parseLibraryId(value: string): LibraryRef | null {
  const colon = value.indexOf(':');
  if (colon <= 0 || colon === value.length - 1) return null;
  const source = value.slice(0, colon);
  if (!(LIBRARY_SOURCES as readonly string[]).includes(source)) return null;
  return { source: source as LibrarySource, id: value.slice(colon + 1) };
}

/** The id of the replay whose file has the SHA-256 `sha256` (lower-case hex), in every source. */
export function replayHashOf(sha256: string): string {
  return sha256.slice(0, 32);
}

/** The library id of the built-in skin stored in the folder `name`: `builtin:<name>`. */
export function builtinSkinId(name: string): string {
  return formatLibraryId({ source: 'builtin', id: name });
}

/**
 * The built-in skin (Clean) used when the user has chosen none, and the one
 * that fills in whatever another skin lacks.
 */
export const DEFAULT_SKIN_ID = builtinSkinId('clean');

/**
 * The item of a library list that `id` names: the one listed under it, or the one that also is
 * in `id`'s source (`alsoIn`: the same set or replay in several sources is listed once).
 */
export function findListed<T extends { readonly id: string; readonly alsoIn?: readonly string[] }>(
  items: readonly T[],
  id: string,
): T | undefined {
  return items.find((item) => item.id === id || item.alsoIn?.includes(id) === true);
}

/** The item of a library list whose file has the hash `hash`, whatever source lists it. */
export function findByHash<T extends { readonly id: string; readonly alsoIn?: readonly string[] }>(
  items: readonly T[],
  hash: string,
): T | undefined {
  return items.find(({ id, alsoIn = [] }) => [id, ...alsoIn].some((at) => at.endsWith(`:${hash}`)));
}

/** Whether `value` names one of the local installations (`LOCAL_SOURCES`). */
export function isLocalSource(value: unknown): value is LocalSource {
  return (LOCAL_SOURCES as readonly unknown[]).includes(value);
}
