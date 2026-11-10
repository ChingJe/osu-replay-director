/**
 * Inspecting media files in a worker thread (`inspect-worker.ts`). The main process asks for a
 * file by its path and gets what core's `inspectMedia` found, or the judgement `judgeMedia` makes
 * of it with the user's ffmpeg and settings. One file at a time, in the order asked; a file that
 * takes longer than the time allowed (a disk that does not answer) is given up on and the
 * worker is replaced, so that one bad file never blocks the next.
 */

import { Worker } from 'node:worker_threads';
import { judgeMedia } from '@ord/core';
import type { ApiErrorCode, FfmpegInfo, JudgeEnv, MediaFacts, MediaJudgement } from '@ord/core';
import { OrdError } from '../errors.ts';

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
  /** The worker's script; the one beside this module by default (development and tests). */
  workerFile?: string | URL;
  /** The longest an inspection may take, ms. */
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

const DEFAULT_TIMEOUT_MS = 30_000;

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
  resolve(reply: InspectedFile): void;
  reject(error: unknown): void;
}

export function createMediaInspector(options: MediaInspectorOptions = {}): MediaInspector {
  const workerFile = options.workerFile ?? new URL('./inspect-worker.ts', import.meta.url);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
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

  /** Throws the worker away, so the next job starts a new one. */
  function discard(): void {
    const old = worker;
    worker = null;
    old?.removeAllListeners();
    void old?.terminate();
  }

  function start(): Worker {
    const created = new Worker(workerFile);
    created.on('message', (reply: InspectReply) => {
      const job = running;
      if (job === null || job.request.id !== reply.id) return;
      if (reply.ok) finish(job, { value: { facts: reply.facts, bytes: reply.bytes } });
      else finish(job, { error: new OrdError(reply.code, reply.message) });
    });
    const failed = (error: unknown) => {
      const job = running;
      discard();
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
      discard();
      finish(job, { error: new OrdError('INTERNAL', 'The file took too long to inspect.') });
    }, timeoutMs);
    worker.postMessage(job.request);
  }

  const inspect = (file: string) =>
    new Promise<InspectedFile>((resolve, reject) => {
      queue.push({ request: { id: nextId++, file }, resolve, reject });
      pump();
    });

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
      for (const job of queue.splice(0)) {
        job.reject(new OrdError('CANCELLED', 'The application is closing.'));
      }
      const job = running;
      discard();
      if (job !== null)
        finish(job, { error: new OrdError('CANCELLED', 'The application is closing.') });
    },
  };
}
