/**
 * The import jobs: files the user brings into the library, one after another in the order they
 * were started. A job reads the file's structure and judges it: a file the application reads as
 * it is is copied (hashing it on the way), checked and indexed; one it cannot read as it is is
 * converted with the user's ffmpeg (`convert-args.ts`) into a file it can, which is then checked
 * as any other. Only one copy or indexing runs at a time (they take the disk) and only one
 * conversion (it takes the processor), so that several files brought together do not fight over
 * either. Each job reports how far it is (at most four times a second) and ends with the file
 * added or an error; the user can cancel a job, and then what was written is removed and the
 * library is as it was. Before anything is written the disk of the library is checked for room.
 *
 * The page never names a path: the handlers give the jobs the paths they know from their tokens.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { ASSET_TYPES, judgeMedia, measuredPixelsPerSecond } from '@ord/core';
import type {
  AssetInfo,
  ConvertQuality,
  FfmpegInfo,
  ImportDone,
  ImportProgress,
  ImportStage,
  MediaFacts,
  SoundChoice,
} from '@ord/core';
import { OrdError, toIpcError } from '../errors.ts';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { TEMPORARY_PREFIX } from '../assets/asset-files.ts';
import { requireSpace } from './disk-space.ts';
import { convertArguments, convertedKind } from './convert-args.ts';
import type { ConversionEncoder } from './convert-args.ts';
import { runConversion } from './convert.ts';
import { judgingFfmpeg } from './inspector.ts';
import type { InspectedFile } from './inspector.ts';
import { Lane } from './lane.ts';

/** What to import: the file at `file`, copied into the library, or converted when it cannot be read as it is. */
export interface ImportRequest {
  file: string;
  store: 'copy';
  /** The quality, size and sound tracks of a conversion (a file read as it is ignores them). */
  quality: ConvertQuality;
  size: 'full' | 'half';
  sounds: SoundChoice;
}

export interface ImportJobsOptions {
  assets: AssetLibrary;
  /** The library's asset folder (it can move). */
  folder(): string;
  /** Reads the structure of a file (a worker thread). */
  inspector: { inspect(file: string): Promise<InspectedFile> };
  /** The user's ffmpeg. */
  ffmpeg: {
    status(): Promise<FfmpegInfo>;
    testEncoders(): Promise<FfmpegInfo>;
  };
  /** A job moved on. */
  progress(progress: ImportProgress): void;
  /** A job ended. */
  done(done: ImportDone): void;
  /** For tests: the free space of the disk of a folder. */
  freeSpace?: (folder: string) => Promise<number | null>;
  /** For tests: the program that runs in place of ffmpeg's executable, with its first arguments. */
  runner?: { executable: string; args: readonly string[] };
}

/** The least time between two progress messages of a job, ms (four a second). */
const PROGRESS_INTERVAL_MS = 250;
/** How much more room than its estimated size a conversion asks for, since the estimate is rough. */
const CONVERTED_ROOM = 1.5;

/** The hardware H.264 encoders, in the order they are tried after libx264. */
const HARDWARE_ENCODERS = [
  'h264_nvenc',
  'h264_qsv',
  'h264_amf',
  'h264_videotoolbox',
] as const satisfies readonly ConversionEncoder[];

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

/** The encoder a conversion of video uses: libx264, else a hardware one that was tried and works, else OpenH264. */
export async function pickEncoder(
  info: FfmpegInfo,
  tested: () => Promise<FfmpegInfo>,
): Promise<ConversionEncoder | null> {
  if (info.media.encoders.libx264) return 'libx264';
  const checked = await tested();
  for (const name of HARDWARE_ENCODERS) {
    if (checked.encoders.some((entry) => entry.encoder === name && entry.state === 'available')) {
      return name;
    }
  }
  return checked.media.encoders.libopenh264 ? 'libopenh264' : null;
}

/** `name` with the extension of what a conversion made. */
function convertedName(name: string, extension: string): string {
  const base = path.basename(name.replaceAll('\\', '/'));
  const dot = base.lastIndexOf('.');
  return `${dot > 0 ? base.slice(0, dot) : base}.${extension}`;
}

export class ImportJobs {
  readonly #options: ImportJobsOptions;
  readonly #jobs = new Map<string, Job>();
  /** Copying and indexing take the disk. */
  readonly #disk = new Lane();
  /** Converting takes the processor. */
  readonly #processor = new Lane();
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
      (result) =>
        this.#end(job, { jobId: id, asset: result.asset, error: null, speed: result.speed }),
      (error: unknown) =>
        this.#end(job, { jobId: id, asset: null, error: toIpcError(error), speed: null }),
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
    while (this.#jobs.size > 0) {
      await Promise.all([...this.#jobs.values()].map((job) => job.finished));
    }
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

  /** A reporter for one stage: tells at most four times a second, and always when the stage ends. */
  #stageReporter(id: string, stage: ImportStage): (ratio: number | null) => void {
    const started = Date.now();
    let lastSent = Number.NEGATIVE_INFINITY;
    return (ratio) => {
      const now = Date.now();
      if (now - lastSent < PROGRESS_INTERVAL_MS && ratio !== 1) return;
      lastSent = now;
      this.#report(id, stage, ratio, now - started);
    };
  }

  async #run(
    job: Job,
    request: ImportRequest,
  ): Promise<{ asset: AssetInfo; speed: number | null }> {
    if (this.#closed) throw new OrdError('CANCELLED', 'The application is closing.');
    const { signal } = job.controller;
    const decided = await this.#disk.run(async () => {
      let size: number;
      try {
        size = (await stat(request.file)).size;
      } catch (error) {
        throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
      }
      const inspected = await this.#options.inspector.inspect(request.file);
      const info = await this.#ffmpegFor(inspected.facts);
      const judgement = judgeMedia(inspected.facts, {
        ffmpeg: judgingFfmpeg(info),
        bytes: size,
        local: true,
        prefs: { linkAboveBytes: 0, sounds: 'each', quality: request.quality },
        pageUnsupported: { video: false, sounds: [] },
        convertPixelsPerSecond: null,
      });
      if (judgement.outcome === 'refused') {
        throw new OrdError('UNSUPPORTED_TYPE', judgement.refusal ?? 'The file cannot be used.');
      }
      if (judgement.outcome === 'blocked') {
        throw new OrdError('FFMPEG_UNAVAILABLE', blockedMessage(judgement.blockedBy));
      }
      if (judgement.outcome === 'convert') {
        const estimate =
          judgement.conversion?.estimates[request.quality][
            request.size === 'half' ? 'half' : 'full'
          ];
        return {
          copied: null,
          convert: {
            facts: inspected.facts,
            info,
            bytes: (estimate?.bytes ?? size) * CONVERTED_ROOM,
          },
        };
      }
      await requireSpace(this.#options.folder(), size, this.#options.freeSpace);
      const report = this.#stageReporter(job.id, 'copying');
      let stage: ImportStage = 'copying';
      const asset = await this.#options.assets.addFile(request.file, ASSET_TYPES, {
        signal,
        progress: (next, ratio) => {
          if (next !== stage) {
            stage = next;
            this.#report(job.id, next, ratio, null);
          } else if (next === 'copying') report(ratio);
        },
      });
      return { copied: asset, convert: null };
    }, signal);
    if (decided.copied !== null) return { asset: decided.copied, speed: null };
    return this.#convert(job, request, decided.convert!);
  }

  /** The ffmpeg's information; a file that has to be converted into video finds out first whether a hardware encoder works when libx264 is missing. */
  async #ffmpegFor(facts: MediaFacts): Promise<FfmpegInfo> {
    const info = await this.#options.ffmpeg.status();
    const needsVideo =
      facts.kind === 'video' || facts.kind === 'other' || facts.image?.sequence === true;
    const software = info.media.encoders.libx264 || info.media.encoders.libopenh264;
    return info.found && needsVideo && !software ? this.#options.ffmpeg.testEncoders() : info;
  }

  async #convert(
    job: Job,
    request: ImportRequest,
    work: { facts: MediaFacts; info: FfmpegInfo; bytes: number },
  ): Promise<{ asset: AssetInfo; speed: number | null }> {
    const { signal } = job.controller;
    const { facts, info } = work;
    if (!info.found || info.path === null) {
      throw new OrdError('FFMPEG_UNAVAILABLE', blockedMessage('noFfmpeg'));
    }
    const needsVideo =
      facts.kind === 'video' || facts.kind === 'other' || facts.image?.sequence === true;
    const encoder = needsVideo
      ? await pickEncoder(info, () => this.#options.ffmpeg.testEncoders())
      : 'libx264';
    if (encoder === null) throw new OrdError('FFMPEG_UNAVAILABLE', blockedMessage('noEncoder'));
    const folder = this.#options.folder();
    await requireSpace(folder, work.bytes, this.#options.freeSpace);
    await mkdir(folder, { recursive: true });
    const kind = convertedKind(facts);
    const output = path.join(
      folder,
      `${TEMPORARY_PREFIX}${randomBytes(6).toString('hex')}.${kind}`,
    );
    const args = convertArguments({
      facts,
      input: request.file,
      output,
      options: { quality: request.quality, size: request.size, sounds: request.sounds },
      tools: info.media,
      encoder,
    });
    const executable = this.#options.runner?.executable ?? info.path;
    const started = Date.now();
    await this.#processor.run(async () => {
      const report = this.#stageReporter(job.id, 'converting');
      await runConversion({
        executable,
        ...(this.#options.runner === undefined
          ? {}
          : { executableArgs: this.#options.runner.args }),
        args,
        output,
        input: request.file,
        durationMs: facts.durationMs,
        signal,
        progress: report,
      });
    }, signal);
    const elapsed = Date.now() - started;
    const asset = await this.#disk.run(
      () =>
        this.#options.assets.addConverted(output, convertedName(request.file, kind), ASSET_TYPES, {
          signal,
          progress: (stage, ratio) => this.#report(job.id, stage, ratio, null),
        }),
      signal,
    );
    return {
      asset,
      speed: measuredPixelsPerSecond(facts, request.quality, request.size === 'half', elapsed),
    };
  }
}

/** What is said when a file has to be converted and cannot be. */
function blockedMessage(reason: 'noFfmpeg' | 'oldFfmpeg' | 'noEncoder' | null): string {
  switch (reason) {
    case 'oldFfmpeg':
      return 'This file has to be converted, which needs ffmpeg 7.1 or newer.';
    case 'noEncoder':
      return 'This file has to be converted, and your ffmpeg has no encoder for it.';
    default:
      return 'This file has to be converted, and that needs ffmpeg, which was not found on this computer.';
  }
}
