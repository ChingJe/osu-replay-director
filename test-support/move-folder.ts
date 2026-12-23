import { rename } from 'node:fs/promises';
import { retryWhileLocked } from '../packages/server/src/fs/file-locks.ts';

/** Renames a folder; on Windows a scanner can hold a file in it that was just written. */
export function moveFolder(from: string, to: string): Promise<void> {
  return retryWhileLocked(() => rename(from, to), { delaysMs: Array<number>(50).fill(100) });
}
