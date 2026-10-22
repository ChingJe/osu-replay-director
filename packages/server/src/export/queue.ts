/**
 * The export queue, in the main process: the jobs the user queued (from the page or the command
 * line), one rendered at a time by the render window. Behind the `export.*` and
 * `exportWorker.*` channels (see `ExportChannels` in `@ord/core` for what each does).
 *
 * - **Kept across restarts**: the items are saved (atomically) to `file` after every change but
 *   progress. On open, an item that was `running` or `cancelling` becomes `failed`
 *   ("Interrupted when the application closed.") and its partial files are deleted; if any item
 *   is still `queued`, the queue opens paused, so nothing starts by itself after a crash.
 * - **Order**: finished items first (by finish time), the running one, then the queued ones in
 *   the user's order. `next` hands out the first queued item when nothing runs and the queue is
 *   not paused.
 * - **Files**: the name is settled when the job starts (`formatFileName` with the job's values,
 *   then `OutputFile.create` in the job's folder or `defaultFolder`); the ffmpeg path's audio goes
 *   to `tempFolder`. A failed or cancelled job's files are deleted.
 * - **Cancelling** a running job marks it `cancelling`; the render window learns it from its next
 *   `progress` call and ends with `fail`; ffmpeg is killed at once.
 * - **Errors** from the worker's writes (disk full, ffmpeg crashed) fail the job with a message
 *   for the user (no paths) and reject the worker's call with that error.
 */

import type {
  ExportJob,
  ExportProgress,
  ExportQueueItem,
  ExportQueueState,
  ExportWork,
  FfmpegInfo,
  FileNameValues,
  RawFrameFormat,
} from '@ord/core';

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
  /** Tells the render window a job may be due (`exportWorker.wake`). */
  wake(): void;
  now?: () => number;
}

export class ExportQueue {
  /** Reads the saved queue (a missing or damaged file is an empty queue) and applies the rules above. */
  static open(options: ExportQueueOptions): Promise<ExportQueue> {
    void options;
    return Promise.reject(new Error('not implemented'));
  }

  state(): ExportQueueState {
    throw new Error('not implemented');
  }

  enqueue(job: ExportJob): Promise<ExportQueueItem> {
    void job;
    return Promise.reject(new Error('not implemented'));
  }

  cancel(id: string): Promise<ExportQueueState> {
    void id;
    return Promise.reject(new Error('not implemented'));
  }

  remove(ids: readonly string[]): Promise<ExportQueueState> {
    void ids;
    return Promise.reject(new Error('not implemented'));
  }

  move(id: string, index: number): Promise<ExportQueueState> {
    void id;
    void index;
    return Promise.reject(new Error('not implemented'));
  }

  setPaused(paused: boolean): Promise<ExportQueueState> {
    void paused;
    return Promise.reject(new Error('not implemented'));
  }

  /** The finished video of a `done` item (absolute), or null when it is not done or the file is gone. */
  outputPath(id: string): Promise<string | null> {
    void id;
    return Promise.reject(new Error('not implemented'));
  }

  next(): Promise<ExportWork | null> {
    return Promise.reject(new Error('not implemented'));
  }

  progress(id: string, progress: ExportProgress): { cancelled: boolean } {
    void id;
    void progress;
    throw new Error('not implemented');
  }

  writeFile(id: string, position: number, data: Uint8Array): Promise<void> {
    void id;
    void position;
    void data;
    return Promise.reject(new Error('not implemented'));
  }

  writeAudio(id: string, position: number, data: Uint8Array): Promise<void> {
    void id;
    void position;
    void data;
    return Promise.reject(new Error('not implemented'));
  }

  startFfmpeg(id: string, format: RawFrameFormat): Promise<void> {
    void id;
    void format;
    return Promise.reject(new Error('not implemented'));
  }

  /** BAD_REQUEST when `data` is not a whole number of frames of the started format. */
  writeFrames(id: string, data: Uint8Array): Promise<void> {
    void id;
    void data;
    return Promise.reject(new Error('not implemented'));
  }

  finish(id: string): Promise<ExportQueueItem> {
    void id;
    return Promise.reject(new Error('not implemented'));
  }

  fail(id: string, message: string): Promise<void> {
    void id;
    void message;
    return Promise.reject(new Error('not implemented'));
  }

  /** Bytes of leftover temporary files (not those of the running job). */
  tempUsage(): Promise<number> {
    return Promise.reject(new Error('not implemented'));
  }

  /** Deletes the leftover temporary files and `.part` files of jobs no longer running. */
  clearTemp(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }

  /** Cancels the running job and saves; for quitting the application. */
  close(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }
}
