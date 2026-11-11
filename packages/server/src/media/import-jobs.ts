/**
 * The import jobs: files the user brings into the library, one after another in the order they
 * were started. A job copies the file (hashing it on the way), checks it and builds its media
 * index; only one copy or indexing runs at a time (they take the disk), so that several files
 * brought together do not fight over it. Each job reports how far it is (at most four times a
 * second) and ends with the file added or an error; the user can cancel a job, and then what was
 * written is removed and the library is as it was. Before anything is written the disk of the
 * library is checked for room (`requireSpace`).
 *
 * The page never names a path: the handlers give the jobs the paths they know from their tokens.
 */

import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { ASSET_TYPES } from '@ord/core';
import type { ImportDone, ImportProgress, ImportStage } from '@ord/core';
import { OrdError, toIpcError } from '../errors.ts';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { requireSpace } from './disk-space.ts';
import { Lane } from './lane.ts';

/** What to import: the file at `file`, copied into the library. */
export interface ImportRequest {
  file: string;
  store: 'copy';
}

export interface ImportJobsOptions {
  assets: AssetLibrary;
  /** The library's asset folder (it can move). */
  folder(): string;
  /** A job moved on. */
  progress(progress: ImportProgress): void;
  /** A job ended. */
  done(done: ImportDone): void;
  /** For tests: the free space of the disk of a folder. */
  freeSpace?: (folder: string) => Promise<number | null>;
}

/** The least time between two progress messages of a job, ms (four a second). */
const PROGRESS_INTERVAL_MS = 250;

interface Job {
  id: string;
  controller: AbortController;
  finished: Promise<void>;
}

/** About how long a stage that is `ratio` done after `elapsedMs` still takes; null when too little is done to tell. */
export function remainingFor(ratio: number | null, elapsedMs: number): number | null {
  if (ratio === null || ratio < 0.02 || elapsedMs < 1000) return null;
  return Math.max(0, Math.round((elapsedMs / ratio) * (1 - ratio)));
}

export class ImportJobs {
  readonly #options: ImportJobsOptions;
  readonly #jobs = new Map<string, Job>();
  /** Copying and indexing take the disk. */
  readonly #disk = new Lane();
  #closed = false;

  constructor(options: ImportJobsOptions) {
    this.#options = options;
  }

  /** How many jobs have not ended (waiting or running). */
  get running(): number {
    return this.#jobs.size;
  }

  /** Starts a job; its id. The job reports through `progress` and `done`; this never throws. */
  start(request: ImportRequest): string {
    const id = randomBytes(16).toString('hex');
    const controller = new AbortController();
    const job: Job = { id, controller, finished: Promise.resolve() };
    this.#jobs.set(id, job);
    this.#report(id, 'queued', null, null);
    job.finished = this.#run(job, request).then(
      (asset) => this.#end(job, { jobId: id, asset, error: null }),
      (error: unknown) => this.#end(job, { jobId: id, asset: null, error: toIpcError(error) }),
    );
    return id;
  }

  /** Cancels the job `jobId`; false when there is no such job (it ended already). */
  cancel(jobId: string): boolean {
    const job = this.#jobs.get(jobId);
    if (job === undefined) return false;
    job.controller.abort();
    return true;
  }

  /** Resolves when every job started so far has ended. */
  async idle(): Promise<void> {
    while (this.#jobs.size > 0)
      await Promise.all([...this.#jobs.values()].map((job) => job.finished));
  }

  /** Cancels every job, waits for them to end, and takes no new ones. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const job of this.#jobs.values()) job.controller.abort();
    await this.idle();
  }

  #end(job: Job, done: ImportDone): void {
    this.#jobs.delete(job.id);
    this.#options.done(done);
  }

  #report(id: string, stage: ImportStage, ratio: number | null, elapsedMs: number | null): void {
    this.#options.progress({
      jobId: id,
      stage,
      ratio,
      remainingMs: elapsedMs === null ? null : remainingFor(ratio, elapsedMs),
    });
  }

  async #run(job: Job, request: ImportRequest) {
    if (this.#closed) throw new OrdError('CANCELLED', 'The application is closing.');
    const { signal } = job.controller;
    return this.#disk.run(async () => {
      let size: number;
      try {
        size = (await stat(request.file)).size;
      } catch (error) {
        throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
      }
      await requireSpace(this.#options.folder(), size, this.#options.freeSpace);
      let stage: ImportStage | null = null;
      let started = Date.now();
      let lastSent = 0;
      return this.#options.assets.addFile(request.file, ASSET_TYPES, {
        signal,
        progress: (next, ratio) => {
          const now = Date.now();
          if (next !== stage) {
            stage = next;
            started = now;
          } else if (now - lastSent < PROGRESS_INTERVAL_MS && ratio !== 1) {
            return;
          }
          lastSent = now;
          this.#report(job.id, next, ratio, now - started);
        },
      });
    }, signal);
  }
}
