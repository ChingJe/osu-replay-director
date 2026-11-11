/**
 * Reading and copying the files an import takes: the first bytes that tell a file's kind, a copy
 * that hashes as it goes (and reports, and can be cancelled, and notices that its source changed),
 * a whole small file read within a limit, and cancelling work that lives in a worker.
 */

import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { OrdError } from '../errors.ts';

/** What watches and can stop the adding of a file that takes a while (a copy of a recording of hours). */
export interface AddOptions {
  /** Aborted to cancel: the file is not added and what was written is removed (CANCELLED). */
  signal?: AbortSignal;
  /** Called as the file is copied (`ratio` from 0 to 1) and when its structure is read and indexed (`ratio` null). */
  progress?: (stage: 'copying' | 'indexing', ratio: number | null) => void;
  /** Called when the file turned out to be in the folder already (the same content): nothing new was written. */
  existed?: () => void;
}

/** How many leading bytes tell a file's kind. */
const HEAD_BYTES = 12;

/** The first bytes of `file` (fewer for a shorter file); NOT_FOUND when it cannot be read. */
export async function readHead(file: string): Promise<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    if (!(await handle.stat()).isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    const head = new Uint8Array(HEAD_BYTES);
    const { bytesRead } = await handle.read(head, 0, HEAD_BYTES, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** The larger-than-the-limit refusal. */
function tooLarge(limit: number): OrdError {
  return new OrdError('UNSUPPORTED_TYPE', `The file is larger than ${limit / 1024 / 1024} MB.`);
}

/** The error of a cancelled import. */
export function cancelled(): OrdError {
  return new OrdError('CANCELLED', 'The import was cancelled.');
}

/** Throws CANCELLED when `signal` was aborted. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw cancelled();
}

/**
 * `task`'s result, or CANCELLED as soon as `signal` is aborted (`task` goes on in its worker and
 * its result is dropped: the workers cannot be interrupted).
 */
export function untilAborted<T>(task: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return task;
  if (signal.aborted) {
    task.catch(() => undefined);
    return Promise.reject(cancelled());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** How often the copy tells how far it is, ms. */
const COPY_PROGRESS_MS = 250;

/**
 * Copies `file` to `target` (a new file), hashing it on the way: its SHA-256 and size. The copy
 * stops with CANCELLED when `options.signal` is aborted; one whose source changed meanwhile (its
 * size or modification time is not what it was when the copy began: another program is writing
 * to it) fails with IN_USE, since what was copied is not one state of the file.
 */
export async function copyHashed(
  file: string,
  target: string,
  options: AddOptions,
): Promise<{ sha256: string; bytes: number }> {
  let source: Awaited<ReturnType<typeof open>>;
  try {
    source = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    const info = await source.stat();
    if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    const sink = await open(target, 'wx');
    try {
      const hash = createHash('sha256');
      const buffer = new Uint8Array(1024 * 1024);
      let bytes = 0;
      let reported = 0;
      for (;;) {
        throwIfAborted(options.signal);
        const { bytesRead } = await source.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        bytes += bytesRead;
        const part = buffer.subarray(0, bytesRead);
        hash.update(part);
        await sink.write(part);
        const now = Date.now();
        if (options.progress !== undefined && now - reported >= COPY_PROGRESS_MS) {
          reported = now;
          options.progress('copying', info.size === 0 ? 1 : Math.min(1, bytes / info.size));
        }
      }
      const after = await source.stat();
      if (bytes !== info.size || after.size !== info.size || after.mtimeMs !== info.mtimeMs) {
        throw new OrdError(
          'IN_USE',
          'The file changed while it was being copied. Is another program still writing it?',
        );
      }
      options.progress?.('copying', 1);
      return { sha256: hash.digest('hex'), bytes };
    } finally {
      await sink.close();
    }
  } finally {
    await source.close();
  }
}

/** The whole file `file`, of at most `limit` bytes. */
export async function readLimited(file: string, limit: number): Promise<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    if (info.size > limit) throw tooLarge(limit);
    // Room for the size it has and one byte more: a file that grew since is refused, not cut.
    const buffer = new Uint8Array(info.size + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > info.size) throw tooLarge(limit);
    }
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}
