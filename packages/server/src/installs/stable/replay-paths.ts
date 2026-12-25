/**
 * The paths of stable's replay files, relative to the stable folder: the
 * scan, the cache and the file server all accept exactly the same ones.
 */

import { foldName, isSafeSegment } from '@ord/core';

/**
 * True when `relPath` (`/`-separated, relative to the stable folder) names an `.osr` file right in
 * `Data/r` or `Replays` (any case). A replay is only listed, cached or served under such a path,
 * and the cache's keys are checked again when read, since the cache file could have been changed.
 */
export function isReplayRelPath(relPath: string): boolean {
  const parts = relPath.split('/');
  if (!parts.every(isSafeSegment) || !foldName(parts.at(-1)!).endsWith('.osr')) return false;
  const folders = parts.slice(0, -1).map(foldName);
  return folders.join('/') === 'data/r' || folders.join('/') === 'replays';
}
