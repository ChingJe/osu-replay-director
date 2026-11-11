/**
 * The media indexes of the files of the asset folder, kept in the cache folder
 * (`<cache>/media-index/<key>.ordidx`, see core's `media/index-file/format.ts`): made in a worker
 * thread when a window first asks for one, never twice at once for a file, and found again by
 * the next window. An index is a cache: deleting it only means it is made again.
 */

import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { SHA256_HEX } from '@ord/core';
import type { ApiErrorCode } from '@ord/core';
import { OrdError } from '../errors.ts';

export interface IndexRequest {
  id: number;
  /** The media file and the library key it is named by. */
  file: string;
  key: string;
  /** Where the index is written. */
  out: string;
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
  /** Makes the index of `key` when there is none; resolves when it is in the folder. NOT_FOUND when the library has no such file. */
  ensure(key: string): Promise<void>;
  /** Where the index of `key` is, or will be. */
  fileOf(key: string): string;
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

  function discard(): void {
    const old = worker;
    worker = null;
    old?.removeAllListeners();
    old?.on('error', () => {});
    void old?.terminate();
  }

  function start(): Worker {
    const created = new Worker(workerFile);
    created.on('message', (reply: IndexReply) => {
      const job = running;
      if (job === null || job.request.id !== reply.id) return;
      finish(job, reply.ok ? null : { error: new OrdError(reply.code, reply.message) });
    });
    const failed = (error: unknown) => {
      const job = running;
      discard();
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
      discard();
      finish(job, { error: new OrdError('INTERNAL', 'The file took too long to index.') });
    }, job.timeoutMs);
    worker.postMessage(job.request);
  }

  async function make(key: string): Promise<void> {
    const out = fileOf(key);
    try {
      await stat(out);
      return;
    } catch {
      // Not made yet.
    }
    const file = await options.resolveFile(key);
    if (file === null) throw new OrdError('NOT_FOUND', 'That file is not in the library.');
    let bytes: number;
    try {
      bytes = (await stat(file)).size;
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    await mkdir(options.folder, { recursive: true });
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

  return {
    fileOf,
    ensure(key) {
      if (!SHA256_HEX.test(key)) {
        return Promise.reject(new OrdError('BAD_REQUEST', 'That is not a library file.'));
      }
      let made = pending.get(key);
      if (made === undefined) {
        made = make(key).finally(() => pending.delete(key));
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
      discard();
      if (job !== null) {
        finish(job, { error: new OrdError('CANCELLED', 'The application is closing.') });
      }
    },
  };
}
