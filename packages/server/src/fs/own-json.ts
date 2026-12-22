// A file that cannot be read is never taken for one that is not there: the next write would put an
// empty file in its place.

import { readFile } from 'node:fs/promises';
import { isLaterVersion, madeByNewer } from '@ord/core';
import { OrdError } from '../errors.ts';
import { keepCopy } from './aside.ts';
import { filesystemFailure } from './failures.ts';
import { isLockError, retryWhileLocked } from './file-locks.ts';
import { isRecord } from './json-guards.ts';

const RETRY_DELAYS_MS = [50, 100, 200, 400];

export type OwnJson<T> =
  | { state: 'ok'; value: T }
  | { state: 'missing' }
  | { state: 'damaged' }
  | { state: 'newer'; error: OrdError };

/** For a `parse`: throws when a newer version wrote `value`, which `what` names to the user. */
export function refuseLater(value: unknown, version: number, what: string): void {
  if (!isRecord(value) || !isLaterVersion(value.version, version)) return;
  throw new OrdError('NEWER_VERSION', madeByNewer(what));
}

/**
 * `parse` answers null for what it does not take, and throws for a newer file (`refuseLater`). `done` says what a failure leaves undone
 * ("nothing was changed").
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
  } catch (error) {
    if (error instanceof OrdError && error.code === 'NEWER_VERSION')
      return { state: 'newer', error };
  }
  return value === null ? { state: 'damaged' } : { state: 'ok', value };
}

/** Before a write: throws for a file of a newer version, which is never written over. */
export async function keepDamaged(
  file: string,
  parse: (value: unknown) => unknown,
  done?: string,
): Promise<void> {
  const read = await readOwnJson(file, parse, done);
  if (read.state === 'newer') throw read.error;
  if (read.state === 'damaged') await keepCopy(file);
}
