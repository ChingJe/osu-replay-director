/**
 * The export queue, in the main process: the jobs the user queued, one rendered at a time by the
 * render window. Behind the `export.*` and `exportWorker.*` channels (see `ExportChannels`).
 *
 * - **Kept across restarts**: the items are saved (atomically) to `file` after every change but
 *   progress; a failed save is logged. On open, an item that was `running` or `cancelling` becomes
 *   `failed` ("Interrupted when the application closed.") and its partial files are deleted; if
 *   any item is still `queued`, the queue opens paused: nothing starts by itself after a crash.
 * - **Order**: finished items first (by finish time), the running one, then the queued ones in
 *   the user's order. `next` hands out the first queued item when nothing runs and the queue is
 *   not paused.
 * - **Files**: the name is settled when the job starts (`formatFileName` with the job's values,
 *   then `OutputFile.create` in the job's folder or `defaultFolder`); the ffmpeg path's audio goes
 *   to `tempFolder`, the job's `QueuedYoutube` beside `file` (`YoutubeStore`). An ended job's files
 *   are deleted, but no complete video (`hasUnnamedVideo`).
 * - **Cancelling** a running job marks it `cancelling`; the render window learns it from its next
 *   `progress` call and ends with `fail`; ffmpeg is killed at once.
 * - **Errors** from the worker's writes fail the job with a message for the user (no paths) and
 *   reject the worker's call with that error.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_EXPORT_WARNINGS,
  formatFileName,
  hasUnnamedVideo,
  isFinishedItem,
  youtubeExtensions,
} from '@ord/core';
import type {
  ExportJob,
  ExportProgress,
  ExportQueueItem,
  ExportQueueState,
  ExportWork,
  FfmpegInfo,
  FileNameValues,
  PeakLimitedLoudness,
  ProfileSide,
  QueuedYoutube,
  RawFrameFormat,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { guardedCalls } from '../logging/guarded.ts';
import type { Guarded } from '../logging/guarded.ts';
import { knownSongsText } from '../installs/known-songs.ts';
import { ActiveJob, audioFileOf, writeFailure } from './active-job.ts';
import { ffmpegExecutable } from './job-ffmpeg.ts';
import { causeCode, jobLine, jobSummary, onlineSummary } from './job-log.ts';
import { OutputFile, UnnamedVideoError } from './output-file.ts';
import { saveProfile } from './profile.ts';
import { leftoverFiles, removeQuietly, sizeOf } from './leftover-files.ts';
import { keptCopies, openQueueFile } from './newer-queue.ts';
import type { OpenedQueue } from './newer-queue.ts';
import { settle, toQueueItem, writeQueue } from './queue-store.ts';
import type { QueueEntry, StoredItem } from './queue-store.ts';
import { YoutubeStore } from './youtube-store.ts';

/** Why a job that was rendering when the application closed failed. */
export const INTERRUPTED_MESSAGE = 'Interrupted when the application closed.';

/** Whether the job `item` is rendering (or being cancelled while it does). */
export function isRunningItem(item: Pick<ExportQueueItem, 'state'>): boolean {
  return item.state === 'running' || item.state === 'cancelling';
}

function isFinished(entry: QueueEntry): boolean {
  return isFinishedItem(entry.item);
}

function isRunning(entry: QueueEntry): boolean {
  return isRunningItem(entry.item);
}

/** The message of a failure for the user: an `OrdError`'s own, else a general one. */
function userMessage(error: unknown, fallback: string): string {
  return error instanceof OrdError ? error.message : fallback;
}

export interface ExportQueueOptions {
  /** Where the queue is kept (absolute; JSON). */
  file: string;
  /** Used when a job has no folder: `<Videos>/osu-replay-director` (absolute). */
  defaultFolder: string;
  /** For the audio of ffmpeg exports (absolute; `<cacheDir>/export-temp`). */
  tempFolder: string;
  /**
   * The item's title and the values of its file name tokens, from the library (the replay's
   * header, the beatmap's metadata, the pp when known). Rejects with NOT_FOUND when the job's
   * replay, beatmap or skin is not in the library.
   */
  describe(job: ExportJob): Promise<{ title: string; fileNameValues: FileNameValues }>;
  /** The current ffmpeg (for jobs that use it). */
  ffmpeg(): Promise<FfmpegInfo>;
  /** Called after every change of the queue (`export.changed`). */
  onChange(state: ExportQueueState): void;
  /** Progress of the running job; already limited to 4 a second by the render window. */
  onProgress(id: string, progress: ExportProgress): void;
  /**
   * Tells the render window a job may be due (`exportWorker.wake`). What it throws (the window
   * cannot be made) is told to who queued a job or resumed the queue.
   */
  wake(): void;
  /**
   * Whether a folder overlaps an osu! folder (`OsuFolders`), which videos are never written into
   * (checked when a job is queued and again when it starts). None does when absent.
   */
  overlapsOsu?(folder: string): Promise<boolean>;
  /** The Songs folder found before that holds `folder`, for the message. */
  knownSongsAt?(folder: string): Promise<string | null>;
  libraryMoving?(): boolean;
  /** Logs a problem that does not fail the job. */
  warn?(message: string, error: unknown): void;
  /** Writes one line about a step of a job to the application's log (never one per frame). */
  note?(message: string): void;
  /**
   * The measuring mode (`ORD_EXPORT_PROFILE=1`): the folder the profile of each export is written
   * to when it is done (the summary is also logged with `info`). Off when absent.
   */
  profile?: { folder: string; info(message: string): void };
  now?: () => number;
}

export class ExportQueue {
  private readonly options: ExportQueueOptions;
  private readonly now: () => number;
  /** Every item; the queued ones in the user's order. */
  private entries: QueueEntry[];
  private paused: boolean;
  /** The job being rendered, with its files. */
  private active: ActiveJob | null = null;
  /** Changes run one after another (each may wait for the disk). */
  private lock: Promise<unknown> = Promise.resolve();
  private closed = false;
  private readonly youtube: YoutubeStore;
  private readonly guarded: Guarded;

  private queueing = 0;

  /** Jobs of an earlier format that were dropped when the queue was opened; told once (`take`). */
  private droppedOldJobs: number;
  /** The copy kept of the jobs a newer version made; told once (`read`). */
  private newerQueueFile: string | null;
  /** What the damaged file was moved to; told once (`read`). */
  private damagedQueueFile: string | null;
  /** What was kept of the queue that cannot be read; told once (`read`). */
  private unreadableJobs: OpenedQueue['unreadableJobs'];
  /** Whether the file holds something that could not be kept beside it: it is not written over. */
  private readonly unsaved: boolean;

  private constructor(options: ExportQueueOptions, stored: OpenedQueue, paused: boolean) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.entries = stored.entries;
    this.paused = paused;
    this.guarded = guardedCalls((...args) => options.warn?.(...args));
    this.droppedOldJobs = stored.droppedOldJobs;
    this.newerQueueFile = stored.newerQueueFile;
    this.damagedQueueFile = stored.damagedQueueFile;
    this.unreadableJobs = stored.unreadableJobs;
    this.unsaved = stored.unsaved;
    this.youtube = new YoutubeStore(options.file);
  }

  /** Reads the saved queue (a missing or damaged file is an empty queue) and applies the rules above. */
  static async open(options: ExportQueueOptions): Promise<ExportQueue> {
    await mkdir(path.dirname(options.file), { recursive: true });
    const stored = await openQueueFile(options.file, (...args) => options.warn?.(...args));
    const now = (options.now ?? Date.now)();
    let interrupted = false;
    for (const entry of stored.entries) {
      // The only audio file a job writes; any other path (an edited queue file) is not deleted.
      if (entry.audioFile !== audioFileOf(options.tempFolder, entry.item.id)) {
        entry.audioFile = null;
      }
      if (!isRunning(entry)) continue;
      interrupted = true;
      settle(entry.item, 'failed');
      entry.item.error = INTERRUPTED_MESSAGE;
      entry.item.finishedAt = now;
      if (await removeQuietly(entry.partFile)) entry.partFile = null;
      if (await removeQuietly(entry.audioFile)) entry.audioFile = null;
    }
    const queued = stored.entries.some((entry) => entry.item.state === 'queued');
    const queue = new ExportQueue(options, stored, stored.paused || queued);
    // The dropped jobs are gone from the file at once, whether or not anything else changed.
    if (
      interrupted ||
      queue.paused !== stored.paused ||
      stored.droppedOldJobs > 0 ||
      stored.newerQueueFile !== null ||
      stored.unreadableJobs !== null
    ) {
      await queue.keep();
    }
    // Jobs that are only in a file this version cannot read keep theirs.
    if (!stored.unsaved && (await keptCopies(options.file)).length === 0) {
      const known = new Set(stored.entries.map((entry) => entry.item.id));
      await queue.youtube.drop((id) => !known.has(id));
    }
    return queue;
  }

  get unfinished(): boolean {
    return this.busy || this.entries.some((entry) => !isFinished(entry));
  }

  get busy(): boolean {
    return this.queueing > 0 || this.entries.some(isRunning);
  }

  libraryReady(): void {
    this.wakeIfDue();
  }

  state(): ExportQueueState {
    const finished = this.entries
      .filter(isFinished)
      .sort((a, b) => (a.item.finishedAt ?? 0) - (b.item.finishedAt ?? 0));
    const running = this.entries.filter(isRunning);
    const queued = this.entries.filter((entry) => entry.item.state === 'queued');
    return {
      items: [...finished, ...running, ...queued].map((entry) => toQueueItem(entry.item)),
      paused: this.paused,
      ...(this.droppedOldJobs > 0 ? { droppedOldJobs: this.droppedOldJobs } : {}),
      ...(this.newerQueueFile === null ? {} : { newerQueueFile: this.newerQueueFile }),
      ...(this.damagedQueueFile === null ? {} : { damagedQueueFile: this.damagedQueueFile }),
      ...(this.unreadableJobs === null ? {} : { unreadableJobs: this.unreadableJobs }),
      ...(this.unsaved ? { unsaved: true as const } : {}),
    };
  }

  /**
   * The queue as the window asks for it when it opens: with the count of the jobs of an earlier
   * format that were dropped, which is told once (later answers do not carry it).
   */
  read(): ExportQueueState {
    const state = this.state();
    this.droppedOldJobs = 0;
    this.newerQueueFile = null;
    this.damagedQueueFile = null;
    this.unreadableJobs = null;
    return state;
  }

  /** Queues `job`; `notes` (how it was made, if differently from what was asked) go in its log. */
  async enqueue(
    job: ExportJob,
    notes: readonly string[] = [],
    youtube: QueuedYoutube | null = null,
  ): Promise<ExportQueueItem> {
    // Checked and counted in one step, so that a move cannot begin while the job is being queued.
    if (this.options.libraryMoving?.() === true) {
      throw new OrdError('LIBRARY_MOVING', 'The library is being moved; try again afterwards.');
    }
    this.queueing++;
    try {
      return await this.add(job, notes, youtube);
    } finally {
      this.queueing--;
    }
  }

  private add(
    job: ExportJob,
    notes: readonly string[],
    youtube: QueuedYoutube | null,
  ): Promise<ExportQueueItem> {
    return this.change(async () => {
      this.checkOpen();
      await this.checkOutputFolder(job);
      const { title, fileNameValues } = await this.options.describe(job);
      if (job.video.encoder.kind === 'ffmpeg') ffmpegExecutable(await this.options.ffmpeg(), job);
      const item: StoredItem = {
        id: randomUUID(),
        job,
        title,
        state: 'queued',
        progress: null,
        fileName: `${formatFileName(job.output.fileNameTemplate, fileNameValues).name}.mp4`,
        error: null,
        queuedAt: this.now(),
        startedAt: null,
        finishedAt: null,
        bytes: null,
        warnings: [],
        peakLimited: null,
        ...(youtube === null
          ? {}
          : { youtubeFiles: youtube.files.png === null ? ('text' as const) : ('both' as const) }),
      };
      const entry: QueueEntry = {
        item,
        folder: null,
        partFile: null,
        audioFile: null,
        ...(youtube?.warning ? { youtubeWarning: youtube.warning } : {}),
      };
      this.entries.push(entry);
      try {
        if (youtube !== null) await this.youtube.keep(item.id, youtube.files);
        await this.save();
      } catch (error) {
        await this.youtube.drop((id) => id === item.id);
        // The caller is told that the job is not queued: it must not be there all the same.
        this.entries = this.entries.filter((other) => other !== entry);
        throw (
          filesystemFailure(error, 'the video was not queued', 'write') ??
          new OrdError('INTERNAL', 'The video could not be queued.', error)
        );
      }
      this.log(item.id, `queued: ${jobSummary(job)}`);
      this.log(item.id, `online data: ${onlineSummary(job.online)}`);
      for (const note of notes) this.log(item.id, `note: ${note}`);
      this.tell();
      if (!this.paused) this.options.wake();
      return toQueueItem(item);
    });
  }

  cancel(id: string): Promise<ExportQueueState> {
    return this.change(async () => {
      const entry = this.entry(id);
      if (entry.item.state === 'queued') {
        settle(entry.item, 'cancelled');
        entry.item.finishedAt = this.now();
        this.log(id, 'cancelled before it started');
        await this.changed();
      } else if (entry.item.state === 'running') {
        entry.item.state = 'cancelling';
        // ffmpeg stops at once; the render window stops at its next progress report.
        await this.active?.stopEncoder().catch(() => {});
        await this.changed();
      }
      return this.state();
    });
  }

  remove(ids: readonly string[]): Promise<ExportQueueState> {
    return this.change(async () => {
      const removed = this.entries.filter((entry) => ids.includes(entry.item.id));
      if (removed.some((entry) => !isFinished(entry))) {
        throw new OrdError('BAD_REQUEST', 'Only finished exports can be removed.');
      }
      if (removed.length === 0) return this.state();
      this.entries = this.entries.filter((entry) => !removed.includes(entry));
      // Leftovers of failed jobs are of no use once the job is gone from the list; a path the
      // running job uses again (its name was free once the leftover was gone) is never one.
      const inUse = this.activeFiles();
      for (const entry of removed) {
        for (const file of [entry.partFile, entry.audioFile]) {
          if (file !== null && !inUse.has(file)) await removeQuietly(file);
        }
      }
      await this.changed();
      return this.state();
    });
  }

  move(id: string, index: number): Promise<ExportQueueState> {
    return this.change(async () => {
      const entry = this.entry(id);
      if (entry.item.state !== 'queued') {
        throw new OrdError('BAD_REQUEST', 'Only waiting exports can be moved.');
      }
      const queued = this.entries.filter((other) => other.item.state === 'queued');
      const others = queued.filter((other) => other !== entry);
      const target = Math.max(0, Math.min(index, others.length));
      others.splice(target, 0, entry);
      this.entries = [...this.entries.filter((other) => other.item.state !== 'queued'), ...others];
      await this.changed();
      return this.state();
    });
  }

  setPaused(paused: boolean): Promise<ExportQueueState> {
    return this.change(async () => {
      if (this.paused !== paused) {
        this.paused = paused;
        await this.changed();
      }
      if (!paused && this.isDue()) this.options.wake();
      return this.state();
    });
  }

  /** The finished video of a `done` item (absolute), or null when it is not done or the file is gone. */
  async outputPath(id: string): Promise<string | null> {
    const entry = this.entries.find((candidate) => candidate.item.id === id);
    if (entry?.item.state !== 'done' || entry.folder === null) return null;
    const file = path.join(entry.folder, entry.item.fileName);
    try {
      return (await stat(file)).isFile() ? file : null;
    } catch {
      return null;
    }
  }

  next(): Promise<ExportWork | null> {
    return this.change(async () => {
      if (this.options.libraryMoving?.() === true) return null;
      while (!this.closed && !this.paused && !this.entries.some(isRunning)) {
        const entry = this.entries.find((candidate) => candidate.item.state === 'queued');
        if (!entry) return null;
        const work = await this.start(entry);
        if (work) return work;
      }
      return null;
    });
  }

  /**
   * Fails the job `next` would start, without starting it, with `message`: for when the render
   * window cannot take it (it keeps going away), so that the jobs after it get their chance.
   * Nothing happens while the queue is paused or a job runs.
   */
  failNextQueued(message: string): Promise<void> {
    return this.change(async () => {
      if (this.closed || this.paused || this.entries.some(isRunning)) return;
      const entry = this.entries.find((candidate) => candidate.item.state === 'queued');
      if (!entry) return;
      settle(entry.item, 'failed');
      entry.item.error = message;
      entry.item.finishedAt = this.now();
      await this.changed();
      this.wakeIfDue();
    });
  }

  progress(id: string, progress: ExportProgress): { cancelled: boolean } {
    const entry = this.entry(id);
    if (entry.item.state !== 'running') return { cancelled: true };
    entry.item.progress = { ...progress };
    this.guarded('The progress of an export could not be told.', () =>
      this.options.onProgress(id, { ...progress }),
    );
    return { cancelled: false };
  }

  writeFile(id: string, position: number, data: Uint8Array): Promise<void> {
    return this.write(id, (active) => active.writeFile(position, data));
  }

  /** Empties the built-in encoder's file so that its next attempt writes from the start. */
  restartFile(id: string): Promise<void> {
    return this.write(id, (active) => active.restartFile());
  }

  writeAudio(id: string, position: number, data: Uint8Array): Promise<void> {
    return this.write(id, (active) => active.writeAudio(position, data));
  }

  /** `threads`: the encoder's threads, 0 for ffmpeg's own choice. */
  startFfmpeg(id: string, format: RawFrameFormat, threads = 0): Promise<void> {
    return this.write(id, async (active) => {
      const { encoder } = active.job.video;
      // The encoder and the input only: the file names are the user's.
      this.log(
        id,
        `starting ffmpeg: ${encoder.kind === 'ffmpeg' ? encoder.encoder : 'none'}, input ` +
          `${format.pixelFormat} ${format.width}x${format.height} at ${format.fps} fps, ` +
          `${threads === 0 ? 'automatic' : threads} threads`,
      );
      await active.startFfmpeg(
        ffmpegExecutable(await this.options.ffmpeg(), active.job),
        format,
        threads,
      );
    });
  }

  /** A line from the render window about job `id`'s step; ignored when the job is not running. */
  note(id: string, message: string): void {
    const entry = this.entries.find((candidate) => candidate.item.id === id);
    if (entry && isRunning(entry)) this.log(id, message);
  }

  /**
   * BAD_REQUEST when `data` is not a whole number of frames of the started format. `sentAt`:
   * when the render window made the call (measuring mode only).
   */
  writeFrames(id: string, data: Uint8Array, sentAt?: number): Promise<void> {
    return this.write(id, (active) => active.writeFrames(data, sentAt));
  }

  /** Measuring mode: keeps what the render window recorded, for the profile written at `finish`. */
  setRenderProfile(id: string, render: ProfileSide): void {
    // Only the measuring mode asks the render window for it (`ExportWork.profile`).
    if (!this.options.profile) throw new OrdError('BAD_REQUEST', 'The measuring mode is off.');
    this.activeFor(id).renderProfile = render;
  }

  /**
   * Completes job `id`'s file. `warnings` are what the render window drew otherwise than the
   * job says; they go on the finished item and into the log. `peakLimited` goes on the item too
   * (information, not logged as a warning).
   */
  async finish(
    id: string,
    warnings: readonly string[] = [],
    peakLimited: PeakLimitedLoudness | null = null,
  ): Promise<ExportQueueItem> {
    const active = this.activeFor(id);
    let bytes: number;
    try {
      bytes = await active.finish();
    } catch (error) {
      throw await this.writeFailed(id, error);
    }
    await saveProfile(this.options, id, active);
    return this.change(async () => {
      const entry = this.entry(id);
      if (this.active !== active || !isRunning(entry)) {
        // Failed, or cancelled by closing the application, while the file was being completed:
        // the item stays as that left it, and its video goes like any ended job's files.
        await removeQuietly(active.output.finalPath);
        throw entry.item.state === 'cancelled'
          ? new OrdError('CANCELLED', 'The export was cancelled.')
          : new OrdError('BAD_REQUEST', 'The export is not running.');
      }
      const told = await this.youtube.putBeside(entry, active.output, (error) =>
        this.options.warn?.('The files beside a video could not be written.', error),
      );
      this.active = null;
      settle(entry.item, 'done');
      entry.item.fileName = active.output.fileName;
      entry.item.bytes = bytes;
      entry.item.warnings = [...told, ...warnings].slice(0, MAX_EXPORT_WARNINGS);
      entry.item.peakLimited = peakLimited && { ...peakLimited };
      for (const warning of warnings) console.warn(`Export ${id}: ${warning}`);
      entry.item.finishedAt = this.now();
      entry.partFile = null;
      entry.audioFile = null;
      this.log(
        id,
        `finished: ${bytes} bytes, ${warnings.length} warnings, ` +
          `${(((entry.item.finishedAt ?? 0) - (entry.item.startedAt ?? 0)) / 1000).toFixed(1)} s`,
      );
      await this.changed();
      this.wakeIfDue();
      return toQueueItem(entry.item);
    });
  }

  fail(id: string, message: string): Promise<void> {
    return this.change(async () => {
      const entry = this.entry(id);
      if (!isRunning(entry)) return;
      await this.end(entry, message);
    });
  }

  /** Bytes of leftover temporary files (not those of the running job). */
  async tempUsage(): Promise<number> {
    let total = 0;
    for (const file of await this.leftovers()) total += await sizeOf(file);
    return total;
  }

  /** Deletes the leftover temporary files and `.part` files of jobs no longer running. */
  clearTemp(): Promise<void> {
    return this.change(async () => {
      for (const file of await this.leftovers()) await removeQuietly(file);
      let changed = false;
      for (const entry of this.entries) {
        if (isRunning(entry) || (entry.partFile === null && entry.audioFile === null)) continue;
        if (!hasUnnamedVideo(entry.item)) entry.partFile = null;
        entry.audioFile = null;
        changed = true;
      }
      if (changed) await this.keep();
    });
  }

  /** Cancels the running job and saves; for quitting the application. */
  close(): Promise<void> {
    return this.change(async () => {
      this.closed = true;
      const running = this.entries.find(isRunning);
      if (running) {
        running.item.state = 'cancelling';
        await this.end(running, null);
      } else {
        await this.keep();
      }
    });
  }

  // -------------------------------------------------------------------------

  /** Runs `work` after the changes before it; the queue's state is changed only inside. */
  private change<T>(work: () => Promise<T>): Promise<T> {
    const result = this.lock.then(work);
    this.lock = result.catch(() => {});
    return result;
  }

  private checkOpen(): void {
    if (this.closed) throw new OrdError('BAD_REQUEST', 'The application is closing.');
  }

  private entry(id: string): QueueEntry {
    const entry = this.entries.find((candidate) => candidate.item.id === id);
    if (!entry) throw new OrdError('NOT_FOUND', 'The export is not in the queue.');
    return entry;
  }

  /** The files of running job `id`; CANCELLED once it is being cancelled. */
  private activeFor(id: string): ActiveJob {
    const entry = this.entry(id);
    if (entry.item.state === 'cancelling')
      throw new OrdError('CANCELLED', 'The export was cancelled.');
    if (entry.item.state !== 'running' || this.active?.id !== id) {
      throw new OrdError('BAD_REQUEST', 'The export is not running.');
    }
    return this.active;
  }

  /**
   * A write of the worker: a failure fails the job (unless it is being cancelled). Writes of
   * frames overlap and must reach ffmpeg in the order of the calls, so nothing here (nor in
   * `ActiveJob.writeFrames` and `FfmpegEncoder.write` below it) may `await` before the first
   * `stdin.write`.
   */
  private async write(id: string, work: (active: ActiveJob) => Promise<void>): Promise<void> {
    const active = this.activeFor(id);
    try {
      await work(active);
    } catch (error) {
      if (error instanceof OrdError && error.code === 'BAD_REQUEST') throw error;
      throw await this.writeFailed(id, error);
    }
  }

  /** Fails running job `id` after a failed write; resolves to the error for the worker. */
  private writeFailed(id: string, error: unknown): Promise<OrdError> {
    return this.change(async () => {
      const entry = this.entries.find((candidate) => candidate.item.id === id);
      if (!entry || !isRunning(entry)) return writeFailure(error);
      if (entry.item.state === 'cancelling') {
        return new OrdError('CANCELLED', 'The export was cancelled.', error);
      }
      const failure = writeFailure(error);
      this.log(id, `a write failed: ${failure.message}${causeCode(error)}`);
      await this.end(
        entry,
        failure.message,
        error instanceof UnnamedVideoError ? error.bytes : null,
      );
      return failure;
    });
  }

  /** Refuses a job whose folder is inside an osu! folder or holds one: those are never written to. */
  private async checkOutputFolder(job: ExportJob): Promise<void> {
    const folder = job.output.folder ?? this.options.defaultFolder;
    if ((await this.options.overlapsOsu?.(folder)) === true) {
      const songs = (await this.options.knownSongsAt?.(folder)) ?? null;
      const where = songs === null ? 'an osu! folder, or contain one' : knownSongsText(songs);
      throw new OrdError(
        'BAD_REQUEST',
        `The folder for videos cannot be inside ${where}. Choose another folder (Change… in the video settings).`,
      );
    }
  }

  /** Starts `entry`: settles its file name and creates its file; null when that failed. */
  private async start(entry: QueueEntry): Promise<ExportWork | null> {
    const { job } = entry.item;
    if (job === undefined) throw new Error(`Export ${entry.item.id} has no job to start.`);
    entry.item.state = 'running';
    entry.item.startedAt = this.now();
    entry.item.progress = null;
    try {
      await this.checkOutputFolder(job);
      const { fileNameValues } = await this.options.describe(job);
      const name = formatFileName(job.output.fileNameTemplate, fileNameValues).name;
      const folder = job.output.folder ?? this.options.defaultFolder;
      const { youtubeFiles } = entry.item;
      const beside = youtubeFiles === undefined ? [] : youtubeExtensions(youtubeFiles);
      const output = await OutputFile.create(folder, name, beside);
      const active = new ActiveJob(
        entry.item.id,
        job,
        output,
        this.options.tempFolder,
        (...args) => this.options.warn?.(...args),
        this.options.profile !== undefined,
      );
      this.active = active;
      // The name was free: what an earlier job left under it is gone, and this file is not its.
      for (const other of this.entries) {
        if (other.partFile === output.partPath) other.partFile = null;
      }
      entry.folder = folder;
      entry.partFile = output.partPath;
      entry.audioFile = job.video.encoder.kind === 'ffmpeg' ? active.audioFile : null;
      entry.item.fileName = output.fileName;
    } catch (error) {
      settle(entry.item, 'failed');
      entry.item.error = userMessage(error, 'The video file could not be created.');
      entry.item.finishedAt = this.now();
      this.log(entry.item.id, `failed to start: ${entry.item.error}${causeCode(error)}`);
      await this.changed();
      return null;
    }
    this.log(entry.item.id, 'started');
    await this.changed();
    return {
      id: entry.item.id,
      job,
      fileName: entry.item.fileName,
      ...(this.options.profile ? { profile: true as const } : {}),
    };
  }

  /**
   * Ends running `entry`: deletes its partial files (not a complete video that only lacks its
   * name, `unnamedBytes` long); `cancelled` when it was being cancelled, else `failed` with
   * `message`.
   */
  private async end(
    entry: QueueEntry,
    message: string | null,
    unnamedBytes: number | null = null,
  ): Promise<void> {
    const active = this.active?.id === entry.item.id ? this.active : null;
    this.active = null;
    const left = active
      ? await active.abort(unnamedBytes !== null)
      : { partLeft: false, audioLeft: false };
    if (!left.partLeft) entry.partFile = null;
    if (!left.audioLeft) entry.audioFile = null;
    const cancelled = entry.item.state === 'cancelling';
    settle(entry.item, cancelled ? 'cancelled' : 'failed');
    entry.item.error = cancelled ? null : (message ?? 'The export failed.');
    entry.item.bytes = unnamedBytes;
    entry.item.finishedAt = this.now();
    this.log(entry.item.id, cancelled ? 'cancelled' : `failed: ${entry.item.error}`);
    await this.changed();
    this.wakeIfDue();
  }

  private leftovers(): Promise<string[]> {
    return leftoverFiles(this.options.tempFolder, this.entries, this.activeFiles());
  }

  /** The files the running job writes: never leftovers, whatever an older entry recorded. */
  private activeFiles(): Set<string> {
    if (!this.active) return new Set();
    return new Set([this.active.output.partPath, this.active.audioFile]);
  }

  /** Writes one line about job `id` to the log. */
  private log(id: string, message: string): void {
    this.options.note?.(jobLine(id, message));
  }

  private isDue(): boolean {
    if (this.closed || this.paused || this.entries.some(isRunning)) return false;
    return this.entries.some((entry) => entry.item.state === 'queued');
  }

  private wakeIfDue(): void {
    if (!this.isDue()) return;
    this.guarded('The render window could not be told of an export that is due.', () =>
      this.options.wake(),
    );
  }

  private async save(): Promise<void> {
    if (this.unsaved) return;
    await writeQueue(this.options.file, { entries: this.entries, paused: this.paused });
  }

  /**
   * Saves what has changed already: a file that cannot be written now must not stop a step half
   * way (a job marked as running that nobody was given would never end). The next change saves
   * the whole queue again.
   */
  private async keep(): Promise<void> {
    try {
      await this.save();
    } catch (error) {
      this.options.warn?.('The export queue could not be saved.', error);
    }
    const ended = new Set(this.entries.filter(isFinished).map((entry) => entry.item.id));
    if (ended.size > 0) await this.youtube.drop((id) => ended.has(id));
  }

  private tell(): void {
    this.guarded('A change of the export queue could not be told.', () =>
      this.options.onChange(this.state()),
    );
  }

  /** Saves and tells the page. */
  private async changed(): Promise<void> {
    await this.keep();
    this.tell();
  }
}
