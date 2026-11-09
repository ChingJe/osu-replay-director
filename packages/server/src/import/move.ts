import { rename } from 'node:fs/promises';
import { OrdError } from '../errors.ts';
import { isLockError, retryWhileLocked } from '../fs/file-locks.ts';

/**
 * Pauses between attempts to move a folder that is locked. On Windows a
 * folder cannot be renamed while a program (a media player, an image viewer,
 * a virus scanner looking at freshly written files) has a file in it open;
 * such locks are often released within moments.
 */
const RETRY_DELAYS_MS = [50, 100, 200, 400];

/**
 * Renames `from` to `to`, retrying for about a second while the source is
 * locked. A lock that outlasts the retries becomes an `IN_USE` error whose
 * message is safe to show; any other error is passed on unchanged.
 */
export async function moveWithRetry(from: string, to: string): Promise<void> {
  try {
    await retryWhileLocked(() => rename(from, to), { delaysMs: RETRY_DELAYS_MS });
  } catch (error) {
    if (!isLockError(error)) throw error;
    throw new OrdError(
      'IN_USE',
      'The files are in use by another program. Close it and try again.',
      error,
    );
  }
}
