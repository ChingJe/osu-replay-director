import { chmod, open, stat } from 'node:fs/promises';
import { retryWhileLocked } from './file-locks.ts';

/** Some drives (RAM disks, network folders) refuse with one of these, `open` included. */
const NOT_OFFERED = new Set(['EINVAL', 'EISDIR', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP']);
/** Waits before retrying a file that a scanner or an indexer looks at (Windows). */
const RETRY_DELAYS_MS = [50, 100, 200, 400, 800];

/** Has the contents of `file` written to its disk; false when its drive offers no such thing. */
export async function flushFile(file: string): Promise<boolean> {
  try {
    await retryWhileLocked(() => flush(file), { delaysMs: RETRY_DELAYS_MS });
    return true;
  } catch (error) {
    if (NOT_OFFERED.has((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}

async function flush(file: string): Promise<void> {
  // Windows flushes only what is open for writing, which a read-only file cannot be.
  const { mode } = await stat(file);
  const unlock = process.platform === 'win32' && (mode & 0o200) === 0;
  if (unlock) await chmod(file, mode | 0o200);
  try {
    const handle = await open(file, process.platform === 'win32' ? 'r+' : 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } finally {
    if (unlock) await chmod(file, mode);
  }
}
