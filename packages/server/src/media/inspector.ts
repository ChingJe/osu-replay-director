/**
 * Inspecting media files in a worker thread (`inspect-worker.ts`). The main process asks for a
 * file by its path and gets what core's `inspectMedia` found, or the judgement `judgeMedia` makes
 * of it with the user's ffmpeg and settings. One file at a time, in the order asked; a file that
 * takes longer than the time allowed (a disk that does not answer) is given up on and the
 * worker is replaced, so that one bad file never blocks the next.
 */

import { stat } from 'node:fs/promises';
import type { Worker } from 'node:worker_threads';
import { judgeMedia } from '@ord/core';
import type { ApiErrorCode, FfmpegInfo, JudgeEnv, MediaFacts, MediaJudgement } from '@ord/core';
import { OrdError } from '../errors.ts';
import { endWorker, startWorker } from './worker-thread.ts';

export interface InspectRequest {
  id: number;
  file: string;
}

export type InspectReply =
  | { id: number; ok: true; facts: MediaFacts; bytes: number }
  | { id: number; ok: false; code: ApiErrorCode; message: string };

export interface InspectedFile {
  facts: MediaFacts;
  bytes: number;
}

/** What the judgement needs besides the file: the ffmpeg, the settings and what the page found out. */
export interface JudgeSettings {
  ffmpeg: FfmpegInfo;
  local: boolean;
  prefs: JudgeEnv['prefs'];
  pageUnsupported: JudgeEnv['pageUnsupported'];
  convertPixelsPerSecond: number | null;
}

export interface MediaInspectorOptions {
  /**
   * The worker's script: `inspect-worker.ts` bundled into one JavaScript file. A worker that runs
   * the TypeScript source crashes the process when it ends (Node's type stripping, run in a
   * worker thread, segfaults at its exit now and then), so there is no default.
   */
  workerFile: string | URL;
  /** The longest every inspection may take, ms; by default it grows with the size of the file (`inspectionTimeoutMs`). */
  timeoutMs?: number;
}

export interface MediaInspector {
  /** The facts about the file `file`; NOT_FOUND when it cannot be read. */
  inspect(file: string): Promise<InspectedFile>;
  /** The judgement of the file `file` with the ffmpeg and settings of `settings`. */
  judge(file: string, settings: JudgeSettings): Promise<MediaJudgement & { bytes: number }>;
  /** Ends the worker; later calls start a new one. */
  close(): Promise<void>;
}

/**
 * The longest an inspection of a file of `bytes` may take, ms: a minute, and a second more for
 * every 100 MB. A large recording on a slow disk, or on a network drive that has to wake up, is
 * read in many small parts, and takes longer than a small one.
 */
export function inspectionTimeoutMs(bytes: number): number {
  return 60_000 + Math.ceil(bytes / (100 * 1024 * 1024)) * 1000;
}

/** The ffmpeg as `judgeMedia` takes it: what it can do, and whether a hardware encoder was found to write H.264. */
export function judgingFfmpeg(info: FfmpegInfo): JudgeEnv['ffmpeg'] {
  if (!info.found) return null;
  // A hardware encoder is listed by builds on computers that have no such hardware: only one that
  // was tried (`testEncoders`) counts. Whoever judges a file with no software encoder tests them first.
  const hardwareH264 = info.encoders.some(
    (support) => support.encoder.startsWith('h264_') && support.state === 'available',
  );
  return { media: info.media, hardwareH264 };
}

interface Job {
  request: InspectRequest;
  /** How long it may take, ms. */
  timeoutMs: number;
  resolve(reply: InspectedFile): void;
  reject(error: unknown): void;
}

export function createMediaInspector(options: MediaInspectorOptions): MediaInspector {
  const { workerFile } = options;
  let closed = false;
  const queue: Job[] = [];
  let worker: Worker | null = null;
  let running: Job | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let nextId = 1;

  /** Ends the running job with `outcome` and starts the next. */
  function finish(job: Job, outcome: { value: InspectedFile } | { error: unknown }): void {
    if (running !== job) return;
    running = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if ('error' in outcome) job.reject(outcome.error);
    else job.resolve(outcome.value);
    pump();
  }

  /** Throws the worker away, so the next job starts a new one; resolves once the worker has ended. */
  function discard(): Promise<unknown> {
    const old = worker;
    worker = null;
    // Ended once its script is loaded: a worker ended while it starts can crash the process.
    return old === null ? Promise.resolve() : endWorker(old);
  }

  function start(): Worker {
    const created = startWorker(workerFile);
    // A worker that was thrown away (`discard`) is not heard any more.
    created.on('message', (reply: InspectReply) => {
      const job = running;
      if (worker !== created || job === null || job.request.id !== reply.id) return;
      if (reply.ok) finish(job, { value: { facts: reply.facts, bytes: reply.bytes } });
      else finish(job, { error: new OrdError(reply.code, reply.message) });
    });
    const failed = (error: unknown) => {
      if (worker !== created) return;
      const job = running;
      void discard();
      if (job !== null) {
        finish(job, { error: new OrdError('INTERNAL', 'The file could not be inspected.', error) });
      }
    };
    created.on('error', failed);
    created.on('exit', () => failed(new Error('The inspection worker ended.')));
    return created;
  }

  function pump(): void {
    if (running !== null) return;
    const job = queue.shift();
    if (job === undefined) return;
    running = job;
    worker ??= start();
    timer = setTimeout(() => {
      // A read that is stuck on the disk cannot be interrupted: the thread is left to end by itself.
      void discard();
      finish(job, { error: new OrdError('INTERNAL', 'The file took too long to inspect.') });
    }, job.timeoutMs);
    worker.postMessage(job.request);
  }

  async function inspect(file: string): Promise<InspectedFile> {
    if (closed) throw new OrdError('CANCELLED', 'The application is closing.');
    let bytes: number;
    try {
      bytes = (await stat(file)).size;
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    return new Promise<InspectedFile>((resolve, reject) => {
      if (closed) {
        reject(new OrdError('CANCELLED', 'The application is closing.'));
        return;
      }
      const timeoutMs = options.timeoutMs ?? inspectionTimeoutMs(bytes);
      queue.push({ request: { id: nextId++, file }, timeoutMs, resolve, reject });
      pump();
    });
  }

  return {
    inspect,
    async judge(file, settings) {
      const { facts, bytes } = await inspect(file);
      const judgement = judgeMedia(facts, {
        ffmpeg: judgingFfmpeg(settings.ffmpeg),
        bytes,
        local: settings.local,
        prefs: settings.prefs,
        pageUnsupported: settings.pageUnsupported,
        convertPixelsPerSecond: settings.convertPixelsPerSecond,
      });
      return { ...judgement, bytes };
    },
    async close() {
      closed = true;
      for (const job of queue.splice(0)) {
        job.reject(new OrdError('CANCELLED', 'The application is closing.'));
      }
      const job = running;
      const ended = discard();
      if (job !== null)
        finish(job, { error: new OrdError('CANCELLED', 'The application is closing.') });
      await ended;
    },
  };
}
