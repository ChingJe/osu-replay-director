/** The `ord://` URLs the renderer reads the library's files through. */

import type { LibraryFolderKind, LibraryItemRef } from '../api-library.ts';
import { parseLibraryId } from './ids.ts';

/**
 * The `ord://` URL of a file inside a library item:
 * `ord://<source>/<kind>/<id>/<path>`, for example
 * `ord://imported/songs/My%20Song/audio.mp3` or
 * `ord://builtin/skins/clean/hitcircle%402x.png`.
 *
 * The item is given either as a {@link LibraryItemRef} or as its kind and
 * library id (`<source>:<id>`); a library id without a known source throws.
 * `relativePath` is `/`-separated, as in a {@link FileIndex} value. The id and
 * every path segment are percent-encoded on their own, so names with spaces,
 * `#`, `%` or non-ASCII text stay intact.
 */
export function ordUrl(ref: LibraryItemRef, relativePath: string): string;
export function ordUrl(kind: LibraryFolderKind, libraryId: string, relativePath: string): string;
export function ordUrl(
  refOrKind: LibraryItemRef | LibraryFolderKind,
  pathOrId: string,
  relativePath?: string,
): string {
  let ref: LibraryItemRef;
  let filePath: string;
  if (typeof refOrKind === 'string') {
    const parsed = parseLibraryId(pathOrId);
    if (parsed === null) throw new Error(`Not a library id: ${JSON.stringify(pathOrId)}`);
    ref = { ...parsed, kind: refOrKind };
    filePath = relativePath ?? '';
  } else {
    ref = refOrKind;
    filePath = pathOrId;
  }
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  return `ord://${ref.source}/${ref.kind}/${encodeURIComponent(ref.id)}/${encodedPath}`;
}

/**
 * The `ord://` URL of a replay's `.osr` file: `ord://<source>/replays/<id>.osr`.
 * Throws for a library id without a known source.
 */
export function replayUrl(libraryId: string): string {
  const ref = parseLibraryId(libraryId);
  if (ref === null) throw new Error(`Not a library id: ${JSON.stringify(libraryId)}`);
  return `ord://${ref.source}/replays/${encodeURIComponent(`${ref.id}.osr`)}`;
}
