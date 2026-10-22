/**
 * What the application stores on disk, for the settings' usage bar (`storage.usage`), and the
 * clean-ups it offers (`storage.clear`): the API cache and the leftovers of exports. The
 * library's own folders are only measured; they are cleared by deleting items.
 */

import path from 'node:path';

/** The osu! API cache's folder in the cache folder (`resolveCacheDir`). */
export function apiCacheDir(cacheDir: string): string {
  return path.join(cacheDir, 'osu-api');
}
