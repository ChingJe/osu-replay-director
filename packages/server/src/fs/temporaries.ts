/**
 * Removing the temporary files `writeFileAtomic` leaves when a crash or an exit cuts a write
 * short. A folder's owner says which targets are its own, so that no other file is touched.
 */

import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { atomicTemporaryTarget } from './atomic-write.ts';

export interface RemoveTemporariesOptions {
  /** Whether the file named `target` in the folder is one the caller writes. */
  isTarget(target: string): boolean;
  /** The current time, ms. */
  now: number;
  /** Only temporary files older than this are removed (a write under way is never one). */
  maxAgeMs: number;
  /**
   * Called with a file that could not be removed, after which the others are still tried.
   * Without it the first failure is thrown.
   */
  onError?(file: string, error: unknown): void;
}

/** Removes the temporary files of writes to the targets `isTarget` accepts from `folder`; none when it is missing. */
export async function removeAtomicTemporaries(
  folder: string,
  options: RemoveTemporariesOptions,
): Promise<void> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  for (const name of names) {
    const target = atomicTemporaryTarget(name);
    if (target === null || !options.isTarget(target)) continue;
    const file = path.join(folder, name);
    try {
      const info = await stat(file).catch(() => null);
      if (info?.isFile() === true && info.mtimeMs < options.now - options.maxAgeMs) {
        await rm(file, { force: true });
      }
    } catch (error) {
      if (options.onError === undefined) throw error;
      options.onError(file, error);
    }
  }
}
