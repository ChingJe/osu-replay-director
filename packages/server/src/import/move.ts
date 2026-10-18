import { rename } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { OrdError } from '../errors.ts';

/**
 * Pauses between attempts to move a folder that is locked. On Windows a
 * folder cannot be renamed while a program (a media player, an image viewer,
 * a virus scanner looking at freshly written files) has a file in it open;
 * such locks are often released within moments.
 */
const RETRY_DELAYS_MS = [50, 100, 200, 400];

/**
 * True for the errors a locked file or folder causes: `EBUSY` everywhere, and
 * on Windows also `EPERM` and `EACCES` (which elsewhere mean a real lack of
 * permission that waiting does not fix).
 */
export function isLockError(error: unknown, platform: NodeJS.Platform = process.platform): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'EBUSY') return true;
  return platform === 'win32' && (code === 'EPERM' || code === 'EACCES');
}

/**
 * Renames `from` to `to`, retrying for about a second while the source is
 * locked. A lock that outlasts the retries becomes an `IN_USE` error whose
 * message is safe to show; any other error is passed on unchanged.
 */
export async function moveWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (!isLockError(error)) throw error;
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) {
        throw new OrdError(
          'IN_USE',
          'The beatmap set or skin is in use by another program. Close it and try again.',
          error,
        );
      }
      await sleep(delay);
    }
  }
}
