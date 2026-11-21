/**
 * What the application stores on disk, for the settings' usage bar (`storage.usage`), and the
 * clean-ups it offers (`storage.clear`): the API cache and the leftovers of exports. The
 * library's own folders are only measured; they are cleared by deleting items.
 */

import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { StorageUsage } from '@ord/core';
import type { DataPaths } from './data-dir.ts';

/** The osu! API cache's folder in the cache folder (`resolveCacheDir`). */
export function apiCacheDir(cacheDir: string): string {
  return path.join(cacheDir, 'osu-api');
}

/**
 * The folder of the pictures downloaded from the website (`PictureStore`): within the API cache's, so that
 * its size and clearing count them.
 */
export function picturesDir(cacheDir: string): string {
  return path.join(apiCacheDir(cacheDir), 'pictures');
}

/** Total size of the files under `folder`, bytes (0 when it is missing); links are not followed. */
export async function folderSize(folder: string): Promise<number> {
  let entries: Dirent[];
  try {
    entries = await readdir(folder, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      total += await folderSize(file);
    } else if (entry.isFile()) {
      try {
        total += (await lstat(file)).size;
      } catch {
        // Removed meanwhile.
      }
    }
  }
  return total;
}

export interface StorageParts {
  paths: Pick<DataPaths, 'songs' | 'skins' | 'replays'>;
  apiCache: { size(): Promise<number>; clear(): Promise<void> };
  exports: { tempUsage(): Promise<number>; clearTemp(): Promise<void> };
}

export interface StorageService {
  usage(): Promise<StorageUsage>;
  /** Deletes the API cache or the export leftovers, then measures again. */
  clear(kind: 'apiCache' | 'exportTemp'): Promise<StorageUsage>;
}

export function createStorageService(parts: StorageParts): StorageService {
  const usage = async (): Promise<StorageUsage> => {
    const [songs, skins, replays, apiCache, exportTemp] = await Promise.all([
      folderSize(parts.paths.songs),
      folderSize(parts.paths.skins),
      folderSize(parts.paths.replays),
      parts.apiCache.size(),
      parts.exports.tempUsage(),
    ]);
    return { songs, skins, replays, apiCache, exportTemp };
  };
  return {
    usage,
    async clear(kind) {
      if (kind === 'apiCache') await parts.apiCache.clear();
      else await parts.exports.clearTemp();
      return usage();
    },
  };
}
