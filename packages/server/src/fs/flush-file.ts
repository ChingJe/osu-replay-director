import { chmod, open, stat } from 'node:fs/promises';

const NOT_OFFERED = new Set(['EINVAL', 'ENOSYS', 'ENOTSUP']);

/** Has the contents of `file` written to its disk; nothing where the file system offers no such thing. */
export async function flushFile(file: string): Promise<void> {
  // Windows flushes only what is open for writing, which a read-only file cannot be.
  const { mode } = await stat(file);
  const unlock = process.platform === 'win32' && (mode & 0o200) === 0;
  if (unlock) await chmod(file, mode | 0o200);
  try {
    const handle = await open(file, process.platform === 'win32' ? 'r+' : 'r');
    try {
      await handle.sync();
    } catch (error) {
      if (!NOT_OFFERED.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
    } finally {
      await handle.close();
    }
  } finally {
    if (unlock) await chmod(file, mode);
  }
}
