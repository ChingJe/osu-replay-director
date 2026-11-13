/**
 * The media indexes of the files of the asset folder, kept in the cache folder
 * (`<cache>/media-index/<key>.ordidx`, see core's `media/index-file/format.ts`): made in a worker
 * thread when a window first asks for one, never twice at once for a file, and found again by
 * the next window. An index is a cache: deleting it only means it is made again.
 */

import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { Worker } from 'node:worker_threads';
import { ASSET_KEY, RECORD_BYTES, headerLength, parseHeader } from '@ord/core';
import type { ApiErrorCode } from '@ord/core';
import { OrdError } from '../errors.ts';
import { temporaryName } from './index-temporary.ts';
import { endWorker, startWorker } from './worker-thread.ts';

export interface IndexRequest {
  id: number;
  /** The media file and the library key it is named by. */
  file: string;
  key: string;
  /** Where the index is written; null to only build it (to find out whether the file can be indexed). */
  out: string | null;
}

export type IndexReply =
  { id: number; ok: true } | { id: number; ok: false; code: ApiErrorCode; message: string };

/** The folder of the indexes inside the cache folder. */
export function mediaIndexDir(cacheDir: string): string {
  return path.join(cacheDir, 'media-index');
}

/**
 * The longest an index of a file of `bytes` may take, ms: five minutes, and five seconds more for
 * every 100 MB (a recording of hours is read block by block, at the speed of its disk).
 */
export function indexTimeoutMs(bytes: number): number {
  return 5 * 60_000 + Math.ceil(bytes / (100 * 1024 * 1024)) * 5000;
}

export interface MediaIndexerOptions {
  /** The cache folder's `media-index` folder (`mediaIndexDir`). */
  folder: string;
  /** The media file of a library key, or null when the library has none. */
  resolveFile(key: string): Promise<string | null>;
  /** The worker's script; the one beside this module by default (development and tests). */
  workerFile?: string | URL;
  /** The longest every index may take, ms; by default it grows with the size of the file (`indexTimeoutMs`). */
  timeoutMs?: number;
}

export interface MediaIndexer {
  /**
   * Makes the index of `key` when there is none (or the one there is of another version, or of
   * another file, or damaged); resolves when it is in the folder. `file` is the file when the
   * library does not have it yet (while it is added); otherwise the library's file is read.
   * NOT_FOUND when there is no such file, UNSUPPORTED_TYPE when it cannot be indexed.
   */
  ensure(key: string, file?: string): Promise<void>;
  /** Builds the index of `file` and throws it away: UNSUPPORTED_TYPE, with what is wrong, when the file cannot be indexed. */
  verify(file: string): Promise<void>;
  /** Where the index of `key` is, or will be. */
  fileOf(key: string): string;
  /** Removes the index of `key` (the file behind it changed): it is made again when it is asked for. */
  forget(key: string): Promise<void>;
  /** Ends the worker; later calls start a new one. */
  close(): Promise<void>;
}

interface Job {
  request: IndexRequest;
  timeoutMs: number;
  resolve(): void;
  reject(error: unknown): void;
}

export function createMediaIndexer(options: MediaIndexerOptions): MediaIndexer {
  const workerFile = options.workerFile ?? new URL('./index-worker.ts', import.meta.url);
  let closed = false;
  const queue: Job[] = [];
  const pending = new Map<string, Promise<void>>();
  let worker: Worker | null = null;
  let running: Job | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let nextId = 1;

  /** Where the worker writes the index of `request` before it renames it (see `index-worker.ts`). */
  const temporaryOf = (request: IndexRequest & { out: string }): string =>
    temporaryName(request.out, request.id);
  let tidied: Promise<void> | null = null;

  /** Removes the half-written indexes a crash or an exit left; once, before the first one is made. */
  function tidy(): Promise<void> {
    tidied ??= readdir(options.folder).then(
      (names) =>
        void Promise.all(
          names
            .filter((name) => name.endsWith('.tmp'))
            .map((name) => rm(path.join(options.folder, name), { force: true })),
        ),
      () => undefined,
    );
    return tidied;
  }

  const fileOf = (key: string): string => path.join(options.folder, `${key}.ordidx`);

  function finish(job: Job, outcome: { error: unknown } | null): void {
    if (running !== job) return;
    running = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (outcome === null) job.resolve();
    else job.reject(outcome.error);
    pump();
  }

  /**
   * Throws the worker away; the temporary file it may have been writing (`job`'s) goes once it
   * has ended. Resolves when that is done.
   */
  function discard(job?: Job | null): Promise<unknown> {
    const old = worker;
    worker = null;
    const ended = old === null ? Promise.resolve(0) : endWorker(old);
    if (job?.request.out) {
      const request = job.request as IndexRequest & { out: string };
      return ended.then(() => rm(temporaryOf(request), { force: true })).catch(() => undefined);
    }
    return ended;
  }

  function start(): Worker {
    const created = startWorker(workerFile);
    // A worker that was thrown away (`discard`) is not heard any more.
    created.on('message', (reply: IndexReply) => {
      const job = running;
      if (worker !== created || job === null || job.request.id !== reply.id) return;
      finish(job, reply.ok ? null : { error: new OrdError(reply.code, reply.message) });
    });
    const failed = (error: unknown) => {
      if (worker !== created) return;
      const job = running;
      void discard(job);
      if (job !== null) {
        finish(job, { error: new OrdError('INTERNAL', 'The file could not be indexed.', error) });
      }
    };
    created.on('error', failed);
    created.on('exit', () => failed(new Error('The indexing worker ended.')));
    return created;
  }

  function pump(): void {
    if (running !== null) return;
    const job = queue.shift();
    if (job === undefined) return;
    running = job;
    worker ??= start();
    timer = setTimeout(() => {
      void discard(job);
      finish(job, { error: new OrdError('INTERNAL', 'The file took too long to index.') });
    }, job.timeoutMs);
    worker.postMessage(job.request);
  }

  /** Whether the index file `out` is whole, of this version and of a file of `bytes` bytes named `key`. */
  async function current(out: string, key: string, bytes: number): Promise<boolean> {
    let handle: FileHandle;
    try {
      handle = await open(out, 'r');
    } catch {
      return false;
    }
    try {
      const first = Buffer.alloc(4);
      if ((await handle.read(first, 0, 4, 0)).bytesRead !== 4) return false;
      const length = headerLength(first);
      const json = Buffer.alloc(length);
      if ((await handle.read(json, 0, length, 4)).bytesRead !== length) return false;
      const header = parseHeader(json);
      if (header.key !== key || header.fileBytes !== bytes) return false;
      // Every page the header lists is in the file (a disk that filled up leaves it cut).
      const tracks = [...(header.video === null ? [] : [header.video]), ...header.sounds];
      let end = 4 + length;
      for (const track of tracks) {
        for (const page of track.pages)
          end = Math.max(end, 4 + length + page.at + page.count * RECORD_BYTES);
      }
      return (await handle.stat()).size >= end;
    } catch {
      return false;
    } finally {
      await handle.close();
    }
  }

  async function make(key: string, given?: string): Promise<void> {
    const out = fileOf(key);
    const file = given ?? (await options.resolveFile(key));
    if (file === null) throw new OrdError('NOT_FOUND', 'That file is not in the library.');
    let bytes: number;
    try {
      bytes = (await stat(file)).size;
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    await mkdir(options.folder, { recursive: true });
    await tidy();
    if (await current(out, key, bytes)) return;
    return new Promise<void>((resolve, reject) => {
      if (closed) {
        reject(new OrdError('CANCELLED', 'The application is closing.'));
        return;
      }
      queue.push({
        request: { id: nextId++, file, key, out },
        timeoutMs: options.timeoutMs ?? indexTimeoutMs(bytes),
        resolve,
        reject,
      });
      pump();
    });
  }

  async function verify(file: string): Promise<void> {
    let bytes: number;
    try {
      bytes = (await stat(file)).size;
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    return new Promise<void>((resolve, reject) => {
      if (closed) {
        reject(new OrdError('CANCELLED', 'The application is closing.'));
        return;
      }
      queue.push({
        request: { id: nextId++, file, key: '0'.repeat(64), out: null },
        timeoutMs: options.timeoutMs ?? indexTimeoutMs(bytes),
        resolve,
        reject,
      });
      pump();
    });
  }

  return {
    fileOf,
    async forget(key) {
      // An index being made is of the file as it was: it ends first (and is then removed with the
      // rest), so that it does not stand under the key once the file is another.
      await pending.get(key)?.catch(() => undefined);
      await rm(fileOf(key), { force: true });
    },
    verify,
    ensure(key, file) {
      if (!ASSET_KEY.test(key)) {
        return Promise.reject(new OrdError('BAD_REQUEST', 'That is not a library file.'));
      }
      let made = pending.get(key);
      if (made === undefined) {
        made = make(key, file).finally(() => pending.delete(key));
        pending.set(key, made);
      }
      return made;
    },
    async close() {
      closed = true;
      for (const job of queue.splice(0)) {
        job.reject(new OrdError('CANCELLED', 'The application is closing.'));
      }
      const job = running;
      const ended = discard(job);
      if (job !== null) {
        finish(job, { error: new OrdError('CANCELLED', 'The application is closing.') });
      }
      await ended;
    },
  };
}
