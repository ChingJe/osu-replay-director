/**
 * Serving the files of a stable installation (`ord://stable/...`): a file is
 * only found below the folder of an item the index lists (a beatmap set in
 * Songs, a skin in Skins, a replay in `Data/r` or `Replays`), through the
 * real directory listings, and its real path must stay inside that area.
 */

import path from 'node:path';
import type { LibraryKind } from '@ord/core';
import type { DirectoryListings } from '../../directory-listings.ts';
import { fail, resolveBelow } from '../../file-resolution.ts';
import type { OrdResolution } from '../../file-resolution.ts';
import { isReplayRelPath } from './replay-paths.ts';
import type { StableIndex } from './stable-index.ts';

/**
 * Resolves `segments` (the item's id, then the file's path; for a replay,
 * `<id>.osr`) to a file of the installation `index` describes.
 */
export async function resolveStableFile(
  index: StableIndex,
  kind: LibraryKind,
  segments: readonly string[],
  listings: DirectoryListings,
): Promise<OrdResolution> {
  const [id, ...rest] = segments;
  if (id === undefined) return fail(404, 'unknown library path');
  if (kind === 'replays') {
    const match = /^(.+)\.osr$/i.exec(id);
    const relPath = match ? index.replayRelPath(match[1]!) : null;
    if (relPath === null) return fail(404, 'unknown replay');
    // Only inside `Data/r` or `Replays`, whatever the index says.
    if (!isReplayRelPath(relPath)) return fail(403, 'replay outside the replay folders');
    const parts = relPath.split('/');
    const name = parts.pop()!;
    return resolveBelow(path.join(index.root, ...parts), [name], listings);
  }
  // Only items of the index: the area holds other folders too (unreadable, skipped).
  const known = kind === 'songs' ? index.beatmapSetFolder(id) : index.skinFolder(id);
  if (known === null) return fail(404, 'unknown item');
  const area = kind === 'songs' ? index.songsPath : index.skinsPath;
  return resolveBelow(area, [path.basename(known), ...rest], listings);
}
