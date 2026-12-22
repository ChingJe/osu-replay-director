/**
 * The JSON files the application reads, changes and writes again. One that cannot be read is never
 * taken for one that is not there: the next write would put an empty file in its place, and what
 * it held would be lost.
 */

import { readFile } from 'node:fs/promises';
import { OrdError } from '../errors.ts';
import { setAside } from './aside.ts';
import { filesystemFailure } from './failures.ts';
import { isLockError, retryWhileLocked } from './file-locks.ts';

/** The waits before reading again a file that another program holds (a scan of a file just written). */
const RETRY_DELAYS_MS = [50, 100, 200, 400];

export type OwnJson<T> =
  | { state: 'ok'; value: T }
  | { state: 'missing' }
  /** Not JSON, or not what `parse` takes (another version). */
  | { state: 'damaged' };

/**
 * What the file `file` holds, as `parse` takes it (null for what it does not take). Throws when
 * the file is there and cannot be read; `done` says what that leaves undone ("nothing was changed").
 */
export async function readOwnJson<T>(
  file: string,
  parse: (value: unknown) => T | null,
  done = 'nothing was changed',
): Promise<OwnJson<T>> {
  let text: string;
  try {
    text = await retryWhileLocked(() => readFile(file, 'utf8'), { delaysMs: RETRY_DELAYS_MS });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing' };
    if (isLockError(error)) {
      const message = `A file of the application is in use by another program, so ${done}. Close it and try again.`;
      throw new OrdError('IN_USE', message, error);
    }
    throw filesystemFailure(error, done, 'read') ?? error;
  }
  let value: T | null = null;
  try {
    value = parse(JSON.parse(text));
  } catch {
    // Not JSON.
  }
  return value === null ? { state: 'damaged' } : { state: 'ok', value };
}

/**
 * To be called before `file` is written: a damaged one is set aside (`setAside`), and this throws,
 * as {@link readOwnJson} does, when the file is there and cannot be read.
 */
export async function keepDamaged(
  file: string,
  parse: (value: unknown) => unknown,
  done?: string,
): Promise<void> {
  if ((await readOwnJson(file, parse, done)).state === 'damaged') await setAside(file);
}
