// Serving the files of an osu!lazer installation (`ord://lazer/...`): a name is looked up in any
// case in the item's own list of files, and only that hash's file is served, after the path checks.

import path from 'node:path';
import type { LibraryKind } from '@ord/core';
import type { DirectoryListings } from '../../directory-listings.ts';
import { fail, resolveBelow } from '../../file-resolution.ts';
import type { OrdResolution } from '../../file-resolution.ts';
import { isSha256Hex } from './lazer-index.ts';
import type { LazerIndex } from './lazer-index.ts';

/**
 * Resolves `segments` (the item's id, then the file's path; for a replay,
 * `<id>.osr`) to a file of the installation `index` describes.
 */
export async function resolveLazerFile(
  index: LazerIndex,
  kind: LibraryKind,
  segments: readonly string[],
  listings: DirectoryListings,
): Promise<OrdResolution> {
  const [id, ...rest] = segments;
  if (id === undefined) return fail(404, 'unknown library path');
  let hash: string | null;
  if (kind === 'replays') {
    const match = /^([0-9a-f]{32})\.osr$/.exec(id);
    hash = match ? index.replayHash(match[1]!) : null;
  } else {
    hash = index.fileHash(kind, id, rest.join('/'));
  }
  if (hash === null) return fail(404, 'not found');
  if (!isSha256Hex(hash)) return fail(403, 'unexpected file hash');
  return resolveBelow(
    path.join(index.root, 'files'),
    [hash.slice(0, 1), hash.slice(0, 2), hash],
    listings,
  );
}
