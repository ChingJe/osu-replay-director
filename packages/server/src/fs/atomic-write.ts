import { randomUUID } from 'node:crypto';
import { rename, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isLockError, retryWhileLocked } from './file-locks.ts';

/**
 * Waits before retrying a rename refused because another process (an antivirus or indexer
 * scanning the new file, a reader of the target) has it open, or another rename onto it is under
 * way (see `isLockError`). Eight attempts in all, about two seconds.
 */
const RENAME_RETRY_DELAYS_MS = [25, 50, 100, 200, 400, 500, 500];

/**
 * Only Windows refuses a rename onto a file that is open; elsewhere a
 * refused rename, `EBUSY` included, does not get better by waiting.
 */
function isRenameLock(error: unknown): boolean {
  return process.platform === 'win32' && isLockError(error);
}

/** Renames `from` onto `to`, waiting while Windows refuses it; `before` runs ahead of each attempt. */
export function renameWithRetry(
  from: string,
  to: string,
  before?: () => Promise<void>,
): Promise<void> {
  return retryWhileLocked(
    async () => {
      await before?.();
      await rename(from, to);
    },
    { delaysMs: RENAME_RETRY_DELAYS_MS, isLocked: isRenameLock },
  );
}

/**
 * The last write queued for each target, by {@link targetKey}. It never
 * rejects, so the next write only waits for it to end.
 */
const queued = new Map<string, Promise<void>>();

/**
 * The absolute path; on Windows, where names that differ only in case are one file, in lower case.
 * `toLowerCase` only approximates NTFS case folding, and links or 8.3 short names give other keys:
 * every caller builds its paths one way, so this is enough.
 */
function targetKey(target: string): string {
  const resolved = path.resolve(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const TEMPORARY = /^(.*)\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/i;

/** Also true for one being written right now, not only for one that a crash left behind. */
export function isAtomicTemporaryOf(name: string, target: string): boolean {
  return atomicTemporaryTarget(name) === target;
}

/** The target the temporary file named `name` was made for by `writeFileAtomic`; null for any other file. */
export function atomicTemporaryTarget(name: string): string | null {
  return TEMPORARY.exec(name)?.[1] ?? null;
}

interface AtomicWriteOptions {
  /**
   * Permissions of the new file (for example `0o600`, readable by its owner only), reduced by
   * the process's umask; Windows keeps only the read-only bit. The default is `0o666`.
   */
  mode?: number;
  /**
   * The modification time the new file has (a number is seconds, as `utimes` takes it): set on
   * the temporary file before the rename, so that no reader (or later writer) ever sees the file
   * with another time.
   */
  modifiedAt?: Date | number;
  /**
   * Runs just before the rename (given the temporary file, written and timed), and again before
   * each new attempt when the target was in use: whoever held it open may have saved it meanwhile.
   * When it throws, the temporary file is removed, the target is left and the error is thrown.
   */
  beforeRename?: (temporary: string) => Promise<void>;
}

async function writeNow(
  target: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions,
): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    // The temporary file is always new, so `mode` applies to it, and the rename keeps it.
    await writeFile(temporary, data, {
      encoding: typeof data === 'string' ? 'utf-8' : null,
      ...(options.mode === undefined ? {} : { mode: options.mode }),
    });
    if (options.modifiedAt !== undefined) {
      await utimes(temporary, options.modifiedAt, options.modifiedAt);
    }
    const before = options.beforeRename;
    await renameWithRetry(
      temporary,
      target,
      before === undefined ? undefined : () => before(temporary),
    );
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * A crash never leaves half a file. When writing or renaming fails, the temporary file is removed
 * and the error is thrown. Writes to one target from this process run in call order, so the last
 * wins: Windows refuses a rename onto a file being replaced; one refused for a lock is retried.
 */
export function writeFileAtomic(
  target: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const key = targetKey(target);
  const write = (queued.get(key) ?? Promise.resolve()).then(() => writeNow(target, data, options));
  const settled = write.then(
    () => {},
    () => {},
  );
  queued.set(key, settled);
  void settled.then(() => {
    if (queued.get(key) === settled) queued.delete(key);
  });
  return write;
}
