import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';

/**
 * Writes `data` to `target` through a temporary file next to it and a
 * rename, so that a crash never leaves half a file. The temporary name is
 * random, so concurrent writers never share one; when writing or renaming
 * fails, the temporary file is removed and the error is thrown.
 */
export async function writeFileAtomic(target: string, data: string): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, 'utf-8');
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
