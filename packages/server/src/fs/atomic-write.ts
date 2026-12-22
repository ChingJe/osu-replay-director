import { randomUUID } from 'node:crypto';
import { rename, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isLockError, retryWhileLocked } from './file-locks.ts';

/**
 * Waits before retrying a rename that is refused because the target is in
 * use (see `isLockError`): another process (an antivirus or indexer scanning
 * the new file, a reader of the target) has it open, or another rename onto
 * it is under way. Eight attempts in all, about two seconds.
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
 * The key of a target in the queue: its absolute path, and on Windows,
 * where names that differ only in case are one file, in lower case.
 *
 * Limits: `toLowerCase` only approximates the case folding of NTFS, and
 * other spellings of one file (through symbolic links or 8.3 short names)
 * get other keys, so their writes are not queued together; every caller
 * builds its paths one way, so this is enough. While another process holds
 * the target open, each queued write to it can wait up to about 1.8 seconds
 * for its rename.
 */
function targetKey(target: string): string {
  const resolved = path.resolve(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** The temporary file `writeFileAtomic` names after its target: `<target>.<uuid>.tmp`. */
const TEMPORARY = /^(.*)\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/i;

/**
 * Whether the file named `name` is a temporary file `writeFileAtomic` makes for a target named
 * `target` in the same folder (one a crash can leave behind, or one being written right now).
 */
export function isAtomicTemporaryOf(name: string, target: string): boolean {
  return atomicTemporaryTarget(name) === target;
}

/** The target the temporary file named `name` was made for by `writeFileAtomic`; null for any other file. */
export function atomicTemporaryTarget(name: string): string | null {
  return TEMPORARY.exec(name)?.[1] ?? null;
}

/** Options of {@link writeFileAtomic}. */
interface AtomicWriteOptions {
  /**
   * Permissions of the new file (for example `0o600`, readable by its owner only), reduced by
   * the process's umask; Windows keeps only the read-only bit. The default is `0o666`.
   */
  mode?: number;
  /**
   * The modification time the new file has: set on the temporary file before the rename, so
   * that no reader (or later writer) ever sees the file with another time.
   */
  modifiedAt?: Date;
  /**
   * Runs after the temporary file is written and just before the rename, and again before each
   * new attempt when the target was in use: whoever held it open may have saved it meanwhile.
   * When it throws, the temporary file is removed, the target is left as it is and the error is
   * thrown.
   */
  beforeRename?: () => Promise<void>;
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
    await renameWithRetry(temporary, target, options.beforeRename);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * Writes `data` to `target` through a temporary file next to it and a
 * rename, so that a crash never leaves half a file and readers see either
 * the old or the new contents. The temporary name is random, so writers in
 * other processes never share one. When writing or renaming fails, the
 * temporary file is removed and the error is thrown.
 *
 * Writes to one target from this process run one after another, in the
 * order they were called, so the last call's contents win: Windows refuses
 * a rename onto a file that another rename is replacing, so concurrent
 * renames would fail there. A rename that is refused anyway (another
 * process has the file open) is retried on Windows with growing delays.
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
