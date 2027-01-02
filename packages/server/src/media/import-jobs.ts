/**
 * The import jobs: files the user brings into the library, one after another in the order they
 * were started. A job reads the file's structure and judges it: a file the application reads as
 * it is is copied (hashing it on the way), checked and indexed; one it cannot read as it is is
 * converted with the user's ffmpeg (`convert-args.ts`) into a file it can, which is then checked
 * as any other. Only one copy or indexing runs at a time (they take the disk) and only one
 * conversion (it takes the processor), so that several files brought together do not fight over
 * either. Each job reports how far it is (at most four times a second) and ends with the file
 * added or an error; the user can cancel a job, and then what was written is removed and the
 * library is as it was (a job cancelled after its last stage began ends as it was going to: it
 * is only noticed between stages, so a job that is already finishing finishes). Before anything is written the disk of the library is checked for room.
 *
 * The page never names a path: the handlers give the jobs the paths they know from their tokens.
 */

import { randomBytes } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { ASSET_TYPES, NO_FFMPEG, judgeMedia } from '@ord/core';
import type {
  AssetInfo,
  BeatmapVideoOrigin,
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
import { throwIfAborted, untilAborted } from '../assets/file-io.ts';
import { isNetworkPath } from '../fs/local-path.ts';
import { requireSpace } from './disk-space.ts';
import {
  convertArguments,
  convertedKind,
  convertedSounds,
  copyLengthMs,
  copyMark,
  hasOwnClock,
} from './convert-args.ts';
import type { ConversionEncoder } from './convert-args.ts';
import { PROGRESS_INTERVAL_MS, runConversion } from './convert.ts';
import { judgingFfmpeg } from './inspector.ts';
import { readableFacts } from './readable-facts.ts';
import { runProgram } from '../ffmpeg/detect.ts';
import type { RunProgram } from '../ffmpeg/detect.ts';
import { clockWithFfmpeg } from '../ffmpeg/probe.ts';
import type { InspectedFile } from './inspector.ts';
import { Lane } from './lane.ts';
import { linkTypeOf, hasIndex } from './link-type.ts';
import { fingerprintOf } from './link-registry.ts';

/** What to import: the file at `file`, copied into the library, or converted when it cannot be read as it is. */
export interface ImportRequest {
  file: string;
  /** Copy the file into the library, or link to it where it is (a file read as it is, not one still being written). */
  store: 'copy' | 'link';
  /** For "Copy into library": the key of the linked file `file` is the original of; the copy then stands for the link. */
  copyOf?: string;
  /** The quality, size and sound tracks of a conversion (a file read as it is ignores them). */
  quality: ConvertQuality;
  size: 'full' | 'half';
  sounds: SoundChoice;
  /** Marks a file this job adds to the library as a beatmap's video; a file the library has already keeps what it was. */
  beatmapVideo?: BeatmapVideoOrigin;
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
  /** Notes a file that could not be read or imported, with the detail (the log). */
  warn?: (message: string, error?: unknown) => void;
  /** For tests: runs ffmpeg when it is asked to read a file. */
  run?: RunProgram;
}

/** How much more room than its estimated size a conversion asks for, since the estimate is rough. */
const CONVERTED_ROOM = 1.5;

/** The hardware H.264 encoders, in the order they are tried after libx264. */
const HARDWARE_ENCODERS = [
  'h264_nvenc',
  'h264_qsv',
  'h264_amf',
  'h264_videotoolbox',
] as const satisfies readonly ConversionEncoder[];

/** What a stage is called in the log: "failed while copying". */
const STAGE_WORDS: Readonly<Record<ImportStage, string>> = {
  queued: 'waiting',
  copying: 'copying',
  converting: 'converting',
  indexing: 'indexing',
};

interface Job {
  id: string;
  /** The stage it last reported, for the log when it fails. */
  stage: ImportStage;
  controller: AbortController;
  finished: Promise<void>;
}

/** About how long a stage that is `ratio` done after `elapsedMs` still takes; null when too little is done to tell. */
export function remainingFor(ratio: number | null, elapsedMs: number): number | null {
  if (ratio === null || ratio < 0.02 || elapsedMs < 1000) return null;
  return Math.max(0, Math.round((elapsedMs / ratio) * (1 - ratio)));
}

/** The encoder a conversion of video uses: libx264, else a hardware one that was tried and works, else OpenH264. */
async function pickEncoder(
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
    const job: Job = { id, stage: 'queued', controller, finished: Promise.resolve() };
    this.#jobs.set(id, job);
    this.#report(id, 'queued', null, null);
    job.finished = this.#run(job, request).then(
      (asset) => this.#end(job, { jobId: id, asset, error: null }),
      (error: unknown) => {
        const failure = toIpcError(error);
        if (failure.code !== 'CANCELLED') {
          this.#options.warn?.(
            `Importing ${request.file} failed while ${STAGE_WORDS[job.stage]} (${failure.code}): ${failure.message}`,
            error,
          );
        }
        this.#end(job, { jobId: id, asset: null, error: failure });
      },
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
    const job = this.#jobs.get(id);
    if (job !== undefined) job.stage = stage;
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

  async #run(job: Job, request: ImportRequest): Promise<AssetInfo> {
    if (this.#closed) throw new OrdError('CANCELLED', 'The application is closing.');
    const { signal } = job.controller;
    // Reading the file's structure, and what takes the disk of the choices that are not a conversion.
    const planned = await this.#disk.run(() => this.#plan(job, request), signal);
    if (planned.convert === null) return planned.asset;
    return this.#convert(job, request, planned.convert);
  }

  /** Inspects and judges the file, then copies or links it; a file that has to be converted is handed back. */
  async #plan(
    job: Job,
    request: ImportRequest,
  ): Promise<
    | { asset: AssetInfo; convert: null }
    | {
        asset: null;
        convert: { facts: MediaFacts; info: FfmpegInfo; bytes: number; label: string };
      }
  > {
    const { signal } = job.controller;
    // Refused before the file is copied or converted: what is recorded of it is written last.
    await this.#options.assets.links.refuseNewer();
    // The path the user picked decides (see `isNetworkPath`); nothing is read of a file that is refused.
    if (request.store === 'link' && isNetworkPath(request.file)) {
      throw new OrdError(
        'BAD_REQUEST',
        'Files on a network share cannot be linked; copy the file instead.',
      );
    }
    let size: number;
    try {
      size = (await stat(request.file)).size;
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    const read = await this.#options.inspector.inspect(request.file);
    // What the application cannot read itself is asked of ffmpeg.
    const readable = await readableFacts(
      read.facts,
      request.file,
      await this.#options.ffmpeg.status(),
      {
        ...(this.#options.warn === undefined ? {} : { warn: this.#options.warn }),
        ...(this.#options.run === undefined ? {} : { run: this.#options.run }),
      },
    );
    const inspected = { ...read, facts: readable };
    const info = await this.#ffmpegFor(inspected.facts);
    const judgement = judgeMedia(inspected.facts, {
      ffmpeg: judgingFfmpeg(info),
      bytes: size,
      local: !isNetworkPath(request.file),
      prefs: { linkMode: 'never', sounds: 'each', quality: request.quality },
      pageUnsupported: { video: false, sounds: [] },
    });
    if (judgement.outcome === 'refused') {
      throw new OrdError('UNSUPPORTED_TYPE', judgement.refusal ?? 'The file cannot be used.');
    }
    if (judgement.outcome === 'blocked') {
      throw new OrdError('FFMPEG_UNAVAILABLE', blockedMessage(judgement.blockedBy));
    }
    // The page chooses a track from what it was shown; the file is read again here.
    const count = inspected.facts.sounds.length;
    const kept = request.sounds.tracks.filter((track) => track < count);
    // A copy of a linked file asks for every track the file may have.
    if (kept.length !== request.sounds.tracks.length && request.copyOf === undefined) {
      throw new OrdError('BAD_REQUEST', 'The file has no such sound track.');
    }
    request.sounds = { tracks: kept, mix: request.sounds.mix && kept.length >= 2 };
    if (judgement.outcome === 'convert') {
      if (request.store === 'link') {
        throw new OrdError('BAD_REQUEST', 'This file has to be converted, so it cannot be linked.');
      }
      const estimate =
        judgement.conversion?.estimates?.[request.quality][
          request.size === 'half' ? 'half' : 'full'
        ];
      return {
        asset: null,
        convert: {
          facts: inspected.facts,
          info,
          bytes: (estimate?.bytes ?? size) * CONVERTED_ROOM,
          label: judgement.conversion?.label ?? '',
        },
      };
    }
    if (request.store === 'link') {
      return { asset: await this.#link(job, request, inspected.facts), convert: null };
    }
    await requireSpace(this.#options.folder(), size, this.#options.freeSpace);
    const report = this.#stageReporter(job.id, 'copying');
    let stage: ImportStage = 'copying';
    const { assets } = this.#options;
    let existed = false;
    const copy = await assets.addFile(request.file, ASSET_TYPES, {
      signal,
      existed: () => {
        existed = true;
      },
      progress: (next, ratio) => {
        if (next !== stage) {
          stage = next;
          this.#report(job.id, next, ratio, null);
        } else if (next === 'copying') report(ratio);
      },
    });
    await assets.links.recordFile(copy.sha256, {
      origin: path.basename(request.file),
      converted: null,
      sounds: request.sounds,
      source: null,
      ...(request.beatmapVideo === undefined ? {} : { beatmapVideo: request.beatmapVideo }),
    });
    if (request.copyOf !== undefined) {
      await assets.links.setCopy(request.copyOf, copy.sha256, existed);
      return { asset: await assets.info(request.copyOf), convert: null };
    }
    return { asset: await assets.info(copy.sha256), convert: null };
  }

  /** Registers the file as linked (read only), then builds its index; the registration is dropped when it cannot be indexed. */
  async #link(job: Job, request: ImportRequest, facts: MediaFacts): Promise<AssetInfo> {
    const { assets } = this.#options;
    const type = linkTypeOf(facts);
    if (type === null) {
      throw new OrdError('BAD_REQUEST', 'This file has to be converted, so it cannot be linked.');
    }
    const { key, existing } = await assets.links.add(request.file, {
      type,
      durationMs: facts.durationMs,
      sounds: request.sounds,
      video: facts.video !== null,
      ...(request.beatmapVideo === undefined ? {} : { beatmapVideo: request.beatmapVideo }),
    });
    // The page reads containers a part at a time through their index.
    if (hasIndex(type)) {
      this.#report(job.id, 'indexing', null, null);
      try {
        await untilAborted(assets.media.index(request.file, key, true), job.controller.signal);
      } catch (error) {
        if (!existing) await assets.links.remove(key);
        throw error;
      }
    }
    return assets.info(key);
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
    work: { facts: MediaFacts; info: FfmpegInfo; bytes: number; label: string },
  ): Promise<AssetInfo> {
    const { signal } = job.controller;
    const { facts, info } = work;
    const { assets } = this.#options;
    const clock = hasOwnClock(facts)
      ? await clockWithFfmpeg(info, request.file, this.#options.run ?? runProgram, signal)
      : null;
    const start = clock?.start ?? null;
    throwIfAborted(signal);
    const plain = `${request.quality}|${request.size}|${JSON.stringify(request.sounds)}`;
    const options = `${plain}${copyMark(facts, start)}`;
    const print = await fingerprintOf(request.file);
    const source = { bytes: print.bytes, head: print.head, tail: print.tail, options };
    const before = await assets.links.convertedFrom(source);
    if (before !== null) {
      const kept = await assets.info(before).catch(() => null);
      if (kept !== null) return kept;
    }
    if (!info.found || info.path === null) {
      throw new OrdError('FFMPEG_UNAVAILABLE', blockedMessage('noFfmpeg'));
    }
    if (start === null && hasOwnClock(facts)) {
      this.#options.warn?.(
        `The start of ${request.file} could not be read from ffmpeg; it is converted without keeping its times.`,
      );
    }
    const needsVideo =
      facts.kind === 'video' || facts.kind === 'other' || facts.image?.sequence === true;
    const encoder = needsVideo
      ? await pickEncoder(info, () => this.#options.ffmpeg.testEncoders())
      : 'libx264';
    if (encoder === null) throw new OrdError('FFMPEG_UNAVAILABLE', blockedMessage('noEncoder'));
    const folder = this.#options.folder();
    await assets.refuseWrites();
    await requireSpace(folder, work.bytes, this.#options.freeSpace);
    await mkdir(folder, { recursive: true });
    const kind = convertedKind(facts);
    const output = path.join(
      folder,
      `${TEMPORARY_PREFIX}${randomBytes(6).toString('hex')}.${kind}`,
    );
    const converting = {
      facts,
      input: request.file,
      output,
      options: { quality: request.quality, size: request.size, sounds: request.sounds },
      tools: info.media,
      encoder,
      version: info.version,
      start,
    };
    const args = convertArguments(converting);
    const executable = this.#options.runner?.executable ?? info.path;
    let added: AssetInfo;
    try {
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
          durationMs: copyLengthMs(facts, start, clock?.lengthFromStart),
          signal,
          progress: report,
        });
      }, signal);
      added = await this.#disk.run(
        () =>
          assets.addConverted(output, convertedName(request.file, kind), ASSET_TYPES, {
            signal,
            progress: (stage, ratio) => this.#report(job.id, stage, ratio, null),
          }),
        signal,
      );
    } finally {
      // Gone already when it was added; left when the job was cancelled while it waited to be.
      await rm(output, { force: true }).catch(() => undefined);
    }
    await assets.links.recordFile(
      added.sha256,
      {
        origin: path.basename(request.file),
        converted: work.label,
        sounds: convertedSounds(converting),
        source,
        ...(request.beatmapVideo === undefined ? {} : { beatmapVideo: request.beatmapVideo }),
      },
      options === plain ? undefined : plain,
    );
    const asset = await assets.info(added.sha256);
    return asset;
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
      return `This file has to be converted, which needs ffmpeg. ${NO_FFMPEG}`;
  }
}
