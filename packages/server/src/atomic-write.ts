import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Error codes of a rename on Windows that another process (an antivirus or
 * indexer scanning the new file, or a reader of the target) briefly blocks.
 */
const WINDOWS_TRANSIENT_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_ATTEMPTS = 4;
const RENAME_RETRY_DELAY_MS = 50;

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      const transient = process.platform === 'win32' && WINDOWS_TRANSIENT_CODES.has(code);
      if (!transient || attempt >= RENAME_ATTEMPTS) throw error;
      await sleep(RENAME_RETRY_DELAY_MS * attempt);
    }
  }
}

/** The temporary file `writeFileAtomic` names after its target: `<target>.<uuid>.tmp`. */
const TEMPORARY = /^(.*)\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/i;

/**
 * Whether the file named `name` is a temporary file `writeFileAtomic` makes for a target named
 * `target` in the same folder (one a crash can leave behind, or one being written right now).
 */
export function isAtomicTemporaryOf(name: string, target: string): boolean {
  return TEMPORARY.exec(name)?.[1] === target;
}

/**
 * Writes `data` to `target` through a temporary file next to it and a
 * rename, so that a crash never leaves half a file and readers see either
 * the old or the new contents. The temporary name is random, so concurrent
 * writers never share one. On Windows a rename that another process briefly
 * blocks is retried a few times. When writing or renaming fails, the
 * temporary file is removed and the error is thrown.
 */
export async function writeFileAtomic(target: string, data: string): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, 'utf-8');
    await renameWithRetry(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
