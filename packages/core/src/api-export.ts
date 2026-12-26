/**
 * Video export over IPC: the payloads of the `export.*`, `ffmpeg.*`, `exportWorker.*` and
 * `storage.*` channels of `IpcContract` (see `api.ts`).
 *
 * The main process keeps the export queue (one job renders at a time; the queue survives a
 * restart). Rendering happens in a hidden window of the application (the render window), which
 * loads a page of its own without any interface (the export page): it takes the next job
 * (`exportWorker.next`), renders and mixes it, and hands the encoded bytes (built-in encoder) or
 * the raw frames and audio (ffmpeg) back to the main process, which writes the file. The main
 * window only queues jobs and watches their progress (`export.changed`, `export.progress`), so
 * the user can keep browsing while a video is made, and the command line can export without
 * showing any window.
 *
 * The `exportWorker.*` channels are answered only for the render window, the others only for the
 * main window (BAD_REQUEST otherwise).
 */

import type { EmptyRequest } from './api.ts';
import type { FfmpegMediaSupport } from './media/capabilities.ts';
import type { ExportBeatmap, ExportJob, FfmpegVideoEncoder } from './export/job.ts';
import type { ProfileSide } from './export/profile.ts';
import type { YoutubeFiles, YoutubeFilesKept } from './export/youtube-files.ts';
import type { LayoutPreset } from './layout-presets/layout-preset.ts';

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

/**
 * - `queued`: waiting its turn (it starts when the jobs before it are done and the queue is not
 *   paused).
 * - `running`: being rendered; `cancelling` once cancelled until the render window stops.
 * - `done`, `failed`, `cancelled`: finished; listed until removed.
 */
export type ExportState = 'queued' | 'running' | 'cancelling' | 'done' | 'failed' | 'cancelled';

/**
 * Where a running export is. `frame`/`frames` count video frames (every phase reports them;
 * `frame` is 0 before the video phase). `renderFps` is the speed of rendering over the last few
 * seconds (frames per second of wall time), `etaSeconds` the estimate of what is left (null
 * until it can be told).
 */
export interface ExportProgress {
  phase: 'preparing' | 'audio' | 'video' | 'finishing';
  frame: number;
  frames: number;
  renderFps: number | null;
  etaSeconds: number | null;
  /**
   * Set once the built-in encoder's hardware attempt stopped answering and the export started
   * again with software encoding; the panel says so.
   */
  softwareRetry?: true;
}

/** What every item of the queue has, whatever its state. */
export interface ExportItemFields {
  /** Assigned by the queue; unique while the item is listed. */
  id: string;
  /** What the video is, for the queue's list: "Sample Player – Velvet Horizon [Crimson Insane]". */
  title: string;
  /** Present while running (and kept as it was when the job ended). */
  progress: ExportProgress | null;
  /**
   * The file's name (no folder) as it will be or was written, after the template is filled in
   * and a ` (2)`, ` (3)`… added when the name was taken; settled when the job starts.
   */
  fileName: string;
  /** Why it failed, for the user (never a path); null unless `failed`. */
  error: string | null;
  /** When it was queued, started and finished (ms since 1970-01-01 UTC); null before. */
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** Size of the complete video, bytes; null unless `done`, or `failed` with an unnamed video (`hasUnnamedVideo`). */
  bytes: number | null;
  /**
   * What the finished video draws otherwise than the job says (an element in a style this
   * version does not draw, drawn in its type's default or left out), for the user; at most
   * {@link MAX_EXPORT_WARNINGS}. Empty unless `done`.
   */
  warnings: string[];
  /**
   * Set on a finished item whose loudness normalisation was held back by the peak ceiling: the
   * level the video reached, and the target it was meant to reach, LUFS. Information about the
   * result, not a problem with it; null otherwise.
   */
  peakLimited: PeakLimitedLoudness | null;
  /** What goes beside the video, or is there once it is `done`; absent: nothing. */
  youtubeFiles?: YoutubeFilesKept;
}

/** What goes beside the video of a job, as it was when the job was queued. */
export interface QueuedYoutube {
  readonly files: YoutubeFiles;
  /** What the finished export tells of them; null when nothing is missing. */
  readonly warning: string | null;
}

/** An item whose video is still to be made or being made: it carries its job. */
export interface ExportUnfinishedItem extends ExportItemFields {
  state: 'queued' | 'running' | 'cancelling';
  job: ExportJob;
}

/**
 * An item that has ended. It no longer carries its job (a job is about 27 KB and nothing reads
 * it again): the list shows what the item itself holds.
 */
export interface ExportFinishedItem extends ExportItemFields {
  state: 'done' | 'failed' | 'cancelled';
}

export type ExportQueueItem = ExportUnfinishedItem | ExportFinishedItem;

/** What a peak-limited normalisation reached against its target. */
export interface PeakLimitedLoudness {
  reachedLufs: number;
  targetLufs: number;
}

/** Most warnings a finished export keeps. */
export const MAX_EXPORT_WARNINGS = 20;

const AND_MORE = /^and (\d+) more$/;

/**
 * `warnings` as a finished item keeps them: a list too long ends with how many it leaves out,
 * counting what a list cut before had left out already.
 */
export function cappedWarnings(warnings: readonly string[]): string[] {
  if (warnings.length <= MAX_EXPORT_WARNINGS) return [...warnings];
  const kept = MAX_EXPORT_WARNINGS - 1;
  const more = warnings
    .slice(kept)
    .reduce((sum, line) => sum + Number(AND_MORE.exec(line)?.[1] ?? 1), 0);
  return [...warnings.slice(0, kept), `and ${more} more`];
}

/** The queue as a whole: its items in order (finished ones first, then running, then queued). */
export interface ExportQueueState {
  items: ExportQueueItem[];
  /** Paused: queued jobs wait; a running job runs on. After a restart the queue starts paused. */
  paused: boolean;
  /**
   * How many jobs that had not finished were dropped when the queue was opened, because an earlier
   * version of the job format made them (they are made again from the studio). Only in the first
   * answer to `export.queue` after the drop; absent otherwise.
   */
  droppedOldJobs?: number;
  /**
   * The name of the copy kept of the queue's file, when a newer version of the application wrote
   * exports in it that this one cannot make. Only in the first answer to `export.queue`.
   */
  newerQueueFile?: string;
  /**
   * How many exports of the queue's file could not be read, and the name of the file beside it
   * they were moved to. Only in the first answer to `export.queue`.
   */
  unreadableJobs?: { count: number; file: string };
  /** The name the queue's file was moved to because it is damaged as a whole. Only in the first answer to `export.queue`. */
  damagedQueueFile?: string;
  /**
   * The queue is only in memory: its file cannot be read now, or what it holds could not be kept
   * beside it, so it is not written over.
   */
  unsaved?: true;
}

// ---------------------------------------------------------------------------
// ffmpeg
// ---------------------------------------------------------------------------

/** One video encoder of ffmpeg and whether it works on this computer. */
export interface FfmpegEncoderSupport {
  encoder: FfmpegVideoEncoder;
  /**
   * `available`: a test encode worked. `missing`: this ffmpeg was built without it.
   * `failed`: it is built in but the test failed (no such GPU, an old driver). `untested`:
   * listed by ffmpeg, not tried yet, or its test took too long to tell (`ffmpeg.testEncoders`
   * tries them).
   */
  state: 'available' | 'missing' | 'failed' | 'untested';
}

export interface FfmpegInfo {
  /** Whether a working ffmpeg was found. */
  found: boolean;
  /** Where it is (the user's own computer, shown in the settings); null when not found. */
  path: string | null;
  /** Whether `path` was picked by the user (else found on PATH or in a usual place). */
  userChosen: boolean;
  /** The version ffmpeg reports, e.g. `7.1`; null when not found. */
  version: string | null;
  /** Every encoder of `FFMPEG_VIDEO_ENCODERS`, in that order. */
  encoders: FfmpegEncoderSupport[];
  /** Whether ffmpeg has its native AAC encoder (all usual builds do). */
  aac: boolean;
  /** What it can do for converting media files that are imported. */
  media: FfmpegMediaSupport;
}

// ---------------------------------------------------------------------------
// The render window
// ---------------------------------------------------------------------------

/**
 * What the main process may call on the render window's page (the export page), as `window.ordExportPage` (through
 * `executeJavaScript`, so the answer arrives as plain data).
 */
export interface ExportPageApi {
  /**
   * The job of a library replay with the user's settings, as the player's export dialog does;
   * with `layoutPreset`, in the look and time line rules of that layout preset (the clips of a job
   * refer to its layout and its play, so the page makes the job in the layout preset's look).
   */
  replayJob(request: {
    replayId: string;
    beatmap: ExportBeatmap;
    layoutPreset?: LayoutPreset;
    /**
     * The frame rate to make the job at (the command line's `--fps`), instead of the settings':
     * the job's time line is cut at the frames of its own rate, so it has to be known from the
     * start.
     */
    fps?: ExportJob['video']['fps'];
  }): Promise<ExportPageJob | ExportPageFailure>;
}

/**
 * How long the export page waits for the beatmap's video of a job's new project (looking at the
 * file, bringing it into the library, reading its length) while nothing moves, ms. Past it the job
 * is made without the video.
 */
export const EXPORT_VIDEO_STALL_MS = 60_000;

/** How long a job made without a playback, as on the command line, waits for the osu! website in all, ms. */
export const EXPORT_WEBSITE_WAIT_MS = 120_000;

/**
 * How long the main process waits for the page's answer to `replayJob` after the last sign of
 * life (a sign restarts it), ms. It is longer than the page's longest wait by the time the page has
 * for everything else (starting, loading the play, and finishing the job), so that a video that is
 * stuck, or a website that is silent, is given up by the page before the main process gives up the
 * page.
 */
export const EXPORT_PAGE_ANSWER_MS =
  Math.max(EXPORT_VIDEO_STALL_MS, EXPORT_WEBSITE_WAIT_MS) + 30_000;

/** What the page answers with: the job, and what it has to tell the user of how the job was made (the beatmap's video left out, and why). */
export interface ExportPageJob {
  job: ExportJob;
  notes: string[];
}

/** What the page answers instead of a job when the settings do not make one (for example a time line that cannot be cut): why, for the user. */
export interface ExportPageFailure {
  error: string;
}

/** A job handed to the render window. */
export interface ExportWork {
  id: string;
  job: ExportJob;
  fileName: string;
  /** Set in the measuring mode (`ORD_EXPORT_PROFILE=1`): the page times its steps and reports them. */
  profile?: true;
}

/**
 * The raw frames the render window sends ffmpeg, top row first: `rgba` (4 bytes a pixel),
 * `yuv420p` (BT.709, limited range, planar: Y, then U and V at half size) or `nv12` (the same
 * colours, U and V interleaved in one plane). Each `exportWorker.writeFrames` call carries
 * whole frames only.
 */
export interface RawFrameFormat {
  width: number;
  height: number;
  fps: number;
  pixelFormat: 'rgba' | 'yuv420p' | 'nv12';
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

/** What the application stores, for the settings' disk usage bar (bytes). */
export interface StorageUsage {
  /** The library folder's imported beatmap sets, skins and replays. */
  songs: number;
  skins: number;
  replays: number;
  /** Cached osu! API answers and pictures. */
  apiCache: number;
  /** Unfinished exports' temporary files (audio and `.part` files of jobs no longer running). */
  exportTemp: number;
}

// ---------------------------------------------------------------------------
// Channels and events
// ---------------------------------------------------------------------------

/** The export channels; part of `IpcContract`. */
export interface ExportChannels {
  /**
   * Adds a job at the end of the queue. BAD_REQUEST when `parseExportJob` rejects it or its folder is not absolute, or
   * when its folder is not on this computer (on a network share) and was not chosen with
   * `dialog.pickOutputFolder` (see `export.checkOutputFolder`); NOT_FOUND when its replay, beatmap or skin is not in the library; FFMPEG_UNAVAILABLE when it
   * asks for ffmpeg and none works. Sends `export.changed`.
   */
  'export.enqueue': {
    request: { job: ExportJob; youtube?: QueuedYoutube };
    response: ExportQueueItem;
  };
  /**
   * Shows a folder picker for the folder of videos; the folder chosen, which `export.enqueue`
   * then takes wherever it is, or null when cancelled.
   */
  'dialog.pickOutputFolder': { request: { title: string }; response: string | null };
  /**
   * Whether `export.enqueue` takes `folder` as a job's folder: an absolute path on this computer,
   * or one chosen with `dialog.pickOutputFolder`. False for a folder on a network share chosen
   * otherwise (a remembered folder, not picked this time), which the user should choose again.
   */
  'export.checkOutputFolder': { request: { folder: string }; response: boolean };
  'export.queue': { request: EmptyRequest; response: ExportQueueState };
  /**
   * Cancels a queued job (it becomes `cancelled`) or a running one (`cancelling`, then
   * `cancelled` once the render window stops; its partial files are deleted). NOT_FOUND for an
   * unknown id; a finished job is left as it is.
   */
  'export.cancel': { request: { id: string }; response: ExportQueueState };
  /** Removes finished jobs from the list (the files stay); BAD_REQUEST for one not finished. */
  'export.remove': { request: { ids: string[] }; response: ExportQueueState };
  /** Moves a queued job to `index` among the queued jobs. */
  'export.move': { request: { id: string; index: number }; response: ExportQueueState };
  'export.setPaused': { request: { paused: boolean }; response: ExportQueueState };
  /** Shows a finished video in the system's file manager. NOT_FOUND when the file is gone. */
  'export.showFile': { request: { id: string }; response: null };
  /** Opens a finished video in the system's player. NOT_FOUND when the file is gone. */
  'export.playFile': { request: { id: string }; response: null };
  /**
   * Finds ffmpeg (the chosen file, else PATH and the usual places) and reads its version and
   * encoders; the result is kept until `ffmpeg.configure`. Does not test the encoders.
   */
  'ffmpeg.status': { request: EmptyRequest; response: FfmpegInfo };
  /**
   * Looks for ffmpeg again, as `ffmpeg.status` does but whatever it kept (a "not found" lasts
   * until then): for a program installed while the app runs.
   */
  'ffmpeg.refresh': { request: EmptyRequest; response: FfmpegInfo };
  /**
   * Uses the ffmpeg `token` names (from `dialog.pickExecutable`; NOT_FOUND for a token the main
   * process does not know), or finds one again when null; then as `ffmpeg.status`.
   */
  'ffmpeg.configure': { request: { token: string | null }; response: FfmpegInfo };
  /** Tries every listed encoder with a one-frame encode (a few seconds each at most). */
  'ffmpeg.testEncoders': { request: EmptyRequest; response: FfmpegInfo };
  /** Shows a file picker for an executable; a token for the file chosen, or null when cancelled. */
  'dialog.pickExecutable': { request: { title: string }; response: string | null };
  'storage.usage': { request: EmptyRequest; response: StorageUsage };
  /** Deletes the API cache or the leftover export files (not those of a running job). */
  'storage.clear': { request: { kind: 'apiCache' | 'exportTemp' }; response: StorageUsage };

  /** Render window: the next job to render (it becomes `running`), or null when none is due. */
  'exportWorker.next': { request: EmptyRequest; response: ExportWork | null };
  /**
   * Render window: reports progress (at most 4 times a second). The answer tells whether the
   * job was cancelled; the render window then stops and calls `exportWorker.fail`.
   */
  'exportWorker.progress': {
    request: { id: string; progress: ExportProgress };
    response: { cancelled: boolean };
  };
  /**
   * Render window, built-in encoder: writes `data` at byte `position` of the output file (the
   * muxer may go back to patch sizes). Positions and lengths are checked against 64 GB.
   */
  'exportWorker.writeFile': {
    request: { id: string; position: number; data: ArrayBuffer };
    response: null;
  };
  /**
   * Render window, built-in encoder: empties the output file, so that the muxer of a new attempt
   * writes the video again from byte 0 (after a hardware encoder stopped answering). Call it
   * once no write of the abandoned attempt is on its way.
   */
  'exportWorker.restartFile': { request: { id: string }; response: null };
  /**
   * Render window, ffmpeg: writes the mixed audio, 32-bit float little-endian, interleaved
   * stereo at 48 kHz, at byte `position` of a temporary file. All of it is written before
   * `exportWorker.startFfmpeg`.
   */
  'exportWorker.writeAudio': {
    request: { id: string; position: number; data: ArrayBuffer };
    response: null;
  };
  /**
   * Render window, ffmpeg: starts ffmpeg on the audio written and frames to come in `format`,
   * with `threads` encoder threads (0: ffmpeg's own choice; at most 64).
   */
  'exportWorker.startFfmpeg': {
    request: { id: string; format: RawFrameFormat; threads: number };
    response: null;
  };
  /**
   * Render window, ffmpeg: one or more whole frames (at most 256 MB), in order. Answers once
   * ffmpeg has taken them (this is the back-pressure: send the next call after the answer).
   */
  'exportWorker.writeFrames': {
    request: {
      id: string;
      data: ArrayBuffer;
      /** Only in the measuring mode: when the call was made (`performance.timeOrigin + performance.now()`, ms). */
      sentAt?: number;
    };
    response: null;
  };
  /**
   * Render window, measuring mode only (`ExportWork.profile`): what the page recorded; sent
   * after the last frame, before `exportWorker.finish`, which writes the profile.
   */
  'exportWorker.profile': { request: { id: string; render: ProfileSide }; response: null };
  /**
   * Render window: one line about a step of job `id` for the application's log file (at most
   * 500 characters; never a player's name or a secret). Ignored when the job is not running.
   */
  'exportWorker.note': { request: { id: string; message: string }; response: null };
  /**
   * Render window: everything is written; closes the file (or waits for ffmpeg) and names it.
   * `warnings` (at most `MAX_EXPORT_WARNINGS`) go on the finished item, and `peakLimited` (null
   * when the loudness reached its target or is not normalised) with them.
   */
  'exportWorker.finish': {
    request: { id: string; warnings: string[]; peakLimited: PeakLimitedLoudness | null };
    response: ExportQueueItem;
  };
  /**
   * Render window: the job failed or was cancelled; `message` is for the user (no paths). The
   * partial files are deleted.
   */
  'exportWorker.fail': { request: { id: string; message: string }; response: null };
}

/** The names of {@link ExportChannels}; `IPC_CHANNELS` includes them. */
export const EXPORT_IPC_CHANNELS = [
  'export.enqueue',
  'dialog.pickOutputFolder',
  'export.checkOutputFolder',
  'export.queue',
  'export.cancel',
  'export.remove',
  'export.move',
  'export.setPaused',
  'export.showFile',
  'export.playFile',
  'ffmpeg.status',
  'ffmpeg.refresh',
  'ffmpeg.configure',
  'ffmpeg.testEncoders',
  'dialog.pickExecutable',
  'storage.usage',
  'storage.clear',
  'exportWorker.next',
  'exportWorker.progress',
  'exportWorker.writeFile',
  'exportWorker.restartFile',
  'exportWorker.writeAudio',
  'exportWorker.startFfmpeg',
  'exportWorker.writeFrames',
  'exportWorker.profile',
  'exportWorker.note',
  'exportWorker.finish',
  'exportWorker.fail',
] as const satisfies readonly (keyof ExportChannels)[];

/** The export events; part of `IpcEvents`. */
export interface ExportEvents {
  /** The queue changed (a job added, started, finished, removed, moved; paused or resumed). */
  'export.changed': ExportQueueState;
  /** Progress of the running job; at most 4 times a second. */
  'export.progress': { id: string; progress: ExportProgress };
  /** To the render window: a job may be due (queued, or the queue resumed); call `exportWorker.next`. */
  'exportWorker.wake': Record<string, never>;
}
