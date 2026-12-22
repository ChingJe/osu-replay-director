import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { atomicTemporaryTarget } from '../fs/atomic-write.ts';
import { MEDIA_FILE } from '../media/link-registry.ts';
import { TEMPORARY_PREFIX } from './asset-files.ts';
import { assetOfName } from './asset-kinds.ts';
import { NAMES_FILE } from './asset-names.ts';

/** Removes the temporary files of imports and atomic writes in `folder` that are at least `maxAgeMs` old at `now` (any age when it is null). */
export async function removeTemporaries(
  folder: string,
  now: number | null,
  maxAgeMs: number,
): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(folder);
  } catch {
    return;
  }
  for (const entry of entries) {
    const target = atomicTemporaryTarget(entry);
    const temporary =
      entry.startsWith(TEMPORARY_PREFIX) ||
      (target !== null &&
        (target === NAMES_FILE || target === MEDIA_FILE || assetOfName(target) !== null));
    if (!temporary) continue;
    const file = path.join(folder, entry);
    try {
      const info = await stat(file);
      if (info.isFile() && (now === null || info.mtimeMs <= now - maxAgeMs))
        await rm(file, { force: true });
    } catch {
      // Gone meanwhile.
    }
  }
}
