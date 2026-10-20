/**
 * The paths of stable's replay files, relative to the stable folder: the
 * scan, the cache and the file server all accept exactly the same ones.
 */

import { foldName } from '@ord/core';
import { isSafeSegment } from '../../path-safety.ts';

/**
 * True when `relPath` (`/`-separated, relative to the stable folder) names an
 * `.osr` file directly inside one of the two replay areas, `Data/r` or
 * `Replays` (in any case), and nothing else: a replay is only ever
 * listed, cached or served under such a path (the cache is a file on disk
 * and could have been changed, so its keys are checked again when read).
 */
export function isReplayRelPath(relPath: string): boolean {
  const parts = relPath.split('/');
  if (!parts.every(isSafeSegment) || !foldName(parts.at(-1)!).endsWith('.osr')) return false;
  const folders = parts.slice(0, -1).map(foldName);
  return folders.join('/') === 'data/r' || folders.join('/') === 'replays';
}
