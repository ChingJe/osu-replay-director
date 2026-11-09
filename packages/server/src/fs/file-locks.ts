/**
 * Telling and waiting out files that another program holds open.
 *
 * On Windows a file or folder often cannot be renamed, replaced or read
 * while another program (the game, a media player, a virus scanner looking
 * at a freshly written file) has it open: the call fails with `EBUSY`,
 * `EPERM` or `EACCES`, and such locks are usually released within moments.
 * Elsewhere open files do not get in the way, and `EPERM` and `EACCES` mean
 * a real lack of permission that waiting does not fix.
 */

import { setTimeout as sleep } from 'node:timers/promises';

/**
 * True for the errors a locked file or folder causes: `EBUSY` everywhere, and
 * on Windows also `EPERM` and `EACCES`.
 */
export function isLockError(error: unknown, platform: NodeJS.Platform = process.platform): boolean {
  const code = (error as NodeJS.ErrnoException | null | undefined)?.code;
  if (code === 'EBUSY') return true;
  return platform === 'win32' && (code === 'EPERM' || code === 'EACCES');
}

/**
 * Whether a failure to move `error`'s file to the trash is a lock: an errno lock code, or the
 * message Windows gives a file another program holds open (the trash reports no code).
 */
export function isTrashLock(error: unknown): boolean {
  if (isLockError(error)) return true;
  const message = error instanceof Error ? error.message : String(error);
  // 0x80070020 and 0x80070021: the sharing and lock violations of a file held open on Windows.
  return /being used by another process|0x8007002[01]|EBUSY/i.test(message);
}

export interface RetryWhileLockedOptions {
  /** The wait before each retry, in milliseconds; there are as many retries as waits. */
  readonly delaysMs: readonly number[];
  /** Which errors are worth a retry. Default: `isLockError` on this platform. */
  readonly isLocked?: (error: unknown) => boolean;
  /** Ends a wait early, rejecting with the abort reason. */
  readonly signal?: AbortSignal | undefined;
}

/**
 * Runs `action`, and runs it again after each of the waits while it fails
 * with an error `isLocked` accepts. The last error, or the first that is not
 * a lock, is thrown.
 */
export async function retryWhileLocked<T>(
  action: () => Promise<T>,
  options: RetryWhileLockedOptions,
): Promise<T> {
  const isLocked = options.isLocked ?? ((error: unknown) => isLockError(error));
  const signal = options.signal;
  for (let attempt = 0; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      const delay = options.delaysMs[attempt];
      if (delay === undefined || !isLocked(error)) throw error;
      await sleep(delay, undefined, signal ? { signal } : {});
    }
  }
}
