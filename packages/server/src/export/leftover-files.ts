/** The files ended exports left behind: what "Clear temporary files" counts and deletes. */

import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { hasUnnamedVideo } from '@ord/core';
import type { QueueEntry } from './queue-store.ts';

/** Whether `file` is gone. */
export async function removeQuietly(file: string | null): Promise<boolean> {
  if (file === null) return true;
  try {
    await rm(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

export async function sizeOf(file: string): Promise<number> {
  try {
    const info = await stat(file);
    return info.isFile() ? info.size : 0;
  } catch {
    return 0;
  }
}

/** The files of `tempFolder` and of `entries` that no running job writes (`inUse`), but no complete video. */
export async function leftoverFiles(
  tempFolder: string,
  entries: readonly QueueEntry[],
  inUse: ReadonlySet<string>,
): Promise<string[]> {
  // No temporary folder: nothing was left.
  const names = await readdir(tempFolder).catch(() => []);
  const files = new Set(names.map((name) => path.join(tempFolder, name)));
  for (const { item, partFile, audioFile } of entries) {
    if (item.state === 'running' || item.state === 'cancelling') continue;
    if (partFile !== null && !hasUnnamedVideo(item)) files.add(partFile);
    if (audioFile !== null) files.add(audioFile);
  }
  return [...files].filter((file) => !inUse.has(file));
}
