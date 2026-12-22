/**
 * Request checks of the export channels (`ExportChannels` in `@ord/core`): the queue, ffmpeg,
 * storage and the render window's `exportWorker.*` channels. A job must pass `parseExportJob`
 * (only a job of the current version is read) and, when it names an output folder, that folder must be
 * absolute on this system.
 */
import path from 'node:path';
import {
  FRAME_RATES,
  MAX_EXPORT_WARNINGS,
  MAX_PROFILE_ENTRIES,
  MAX_PROFILE_FRAMES,
  MAX_THUMBNAIL_BYTES,
  MAX_YOUTUBE_TEXT,
  isPlainObject,
  parseExportJob,
} from '@ord/core';
import type { ExportChannels, ExportJob } from '@ord/core';
import {
  MAX_TITLE_LENGTH,
  hasExactKeys,
  idRequest,
  isBytes,
  isCount,
  isEmptyRequest,
  isIntegerIn,
  isPath,
  isText,
} from './request-shapes.ts';
import { isOfferToken } from './offered-paths.ts';

/** Longest queue item id; the queue's ids are far shorter. */
const MAX_JOB_ID_LENGTH = 64;
/** Most ids in one `export.remove`. */
const MAX_REMOVE_IDS = 1000;
/** Most bytes in one write from the render window. */
const MAX_WRITE_BYTES = 256 * 1024 * 1024;
/** Largest file position a write may reach (64 GiB). */
const MAX_FILE_BYTES = 64 * 1024 ** 3;
/** Longest failure message from the render window. */
const MAX_MESSAGE_LENGTH = 1000;
/** The longest line the render window may write to the log. */
const MAX_NOTE_LENGTH = 500;
/** Largest raw frame side accepted (8K). */
const MAX_FRAME_SIDE = 8192;
/** The most encoder threads a job may ask ffmpeg for. */
const MAX_FFMPEG_THREADS = 64;
const PROGRESS_PHASES: readonly unknown[] = ['preparing', 'audio', 'video', 'finishing'];

function isJobId(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= MAX_JOB_ID_LENGTH && /^[A-Za-z0-9_-]+$/.test(value)
  );
}

/**
 * `value` as a job for this system's queue, or what is wrong
 * with it (`parseExportJob`'s problem, or an output folder that is not absolute here).
 */
export function readQueueableJob(value: unknown): { job: ExportJob } | { error: string } {
  const parsed = parseExportJob(value);
  if (!('job' in parsed)) return parsed;
  const { folder } = parsed.job.output;
  return folder === null || path.isAbsolute(folder)
    ? parsed
    : { error: 'output.folder must be absolute.' };
}

/** A `QueuedYoutube`; the handler checks the picture. */
function isQueuedYoutube(value: unknown): boolean {
  if (!hasExactKeys(value, ['files', 'warning'])) return false;
  const { files, warning } = value;
  return (
    (warning === null || isText(warning, MAX_MESSAGE_LENGTH)) &&
    (files === null ||
      (hasExactKeys(files, ['png', 'text']) &&
        isBytes(files.png, MAX_THUMBNAIL_BYTES) &&
        isText(files.text, MAX_YOUTUBE_TEXT)))
  );
}

/**
 * `{ job, youtube? }`: a valid job whose output folder, if any, is absolute and without NUL.
 * Whether a folder on a network share may be used is the handler's to tell (see
 * `output-folders.ts`).
 */
function isEnqueueRequest(value: unknown): boolean {
  const beside = isPlainObject(value) && Object.hasOwn(value, 'youtube');
  if (!hasExactKeys(value, beside ? ['job', 'youtube'] : ['job'])) return false;
  if (beside && !isQueuedYoutube(value.youtube)) return false;
  const read = readQueueableJob(value.job);
  if ('error' in read) return false;
  const { folder } = read.job.output;
  return folder === null || isPath(folder);
}

function isTitleRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['title']) &&
    typeof value.title === 'string' &&
    value.title.length <= MAX_TITLE_LENGTH
  );
}

function isNullOrNonNegative(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

/** An `ExportProgress`: a known phase, `frame <= frames`, and optional rates. */
function isProgress(value: unknown): boolean {
  const keys = ['phase', 'frame', 'frames', 'renderFps', 'etaSeconds'];
  // Set only after the hardware encoder stopped answering.
  const retry = isPlainObject(value) && Object.hasOwn(value, 'softwareRetry');
  if (retry && value.softwareRetry !== true) return false;
  return (
    hasExactKeys(value, retry ? [...keys, 'softwareRetry'] : keys) &&
    PROGRESS_PHASES.includes(value.phase) &&
    isCount(value.frame) &&
    isCount(value.frames) &&
    value.frame <= value.frames &&
    isNullOrNonNegative(value.renderFps) &&
    isNullOrNonNegative(value.etaSeconds)
  );
}

/** `{ id, position, data }`: bytes to write at a position, within 64 GiB. */
function isWriteAtRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['id', 'position', 'data'])) return false;
  const { id, position, data } = value;
  if (!isJobId(id) || !isCount(position) || !isBytes(data, MAX_WRITE_BYTES)) return false;
  const length = data instanceof ArrayBuffer ? data.byteLength : data.length;
  return position + length <= MAX_FILE_BYTES;
}

/** A `RawFrameFormat`: even sides up to 8K, a frame rate of the settings, a known pixel format. */
function isRawFrameFormat(value: unknown): boolean {
  if (!hasExactKeys(value, ['width', 'height', 'fps', 'pixelFormat'])) return false;
  const { width, height, fps, pixelFormat } = value;
  return (
    isIntegerIn(width, 2, MAX_FRAME_SIDE) &&
    isIntegerIn(height, 2, MAX_FRAME_SIDE) &&
    width % 2 === 0 &&
    height % 2 === 0 &&
    (FRAME_RATES as readonly unknown[]).includes(fps) &&
    (pixelFormat === 'rgba' || pixelFormat === 'yuv420p' || pixelFormat === 'nv12')
  );
}

/** A name in a profile: letters and digits, starting with a letter. */
const PROFILE_NAME = /^[a-zA-Z][a-zA-Z0-9]{0,31}$/;

/** A `ProfileSide`: a few named series of finite, non-negative numbers, and named counters. */
function isProfileSide(value: unknown): boolean {
  if (!hasExactKeys(value, ['series', 'counters'])) return false;
  const { series, counters } = value;
  if (!isPlainObject(series) || !isPlainObject(counters)) return false;
  const seriesNames = Object.keys(series);
  const counterNames = Object.keys(counters);
  if (Reflect.ownKeys(series).length !== seriesNames.length) return false;
  if (Reflect.ownKeys(counters).length !== counterNames.length) return false;
  if (seriesNames.length > MAX_PROFILE_ENTRIES || counterNames.length > MAX_PROFILE_ENTRIES) {
    return false;
  }
  return (
    seriesNames.every((name) => {
      const values = series[name];
      return (
        PROFILE_NAME.test(name) &&
        Array.isArray(values) &&
        values.length <= MAX_PROFILE_FRAMES &&
        // `every` skips the holes of a sparse array, which a structured clone keeps.
        Object.keys(values).length === values.length &&
        values.every((item) => isNonNegativeNumber(item))
      );
    }) &&
    counterNames.every((name) => PROFILE_NAME.test(name) && isNonNegativeNumber(counters[name]))
  );
}

function isNonNegativeNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export const EXPORT_VALIDATORS: {
  readonly [C in keyof ExportChannels]: (request: unknown) => boolean;
} = {
  'export.enqueue': isEnqueueRequest,
  'dialog.pickOutputFolder': isTitleRequest,
  'export.checkOutputFolder': (value) => hasExactKeys(value, ['folder']) && isPath(value.folder),
  'export.queue': isEmptyRequest,
  'export.cancel': idRequest(isJobId),
  'export.remove': (value) =>
    hasExactKeys(value, ['ids']) &&
    Array.isArray(value.ids) &&
    value.ids.length > 0 &&
    value.ids.length <= MAX_REMOVE_IDS &&
    value.ids.every(isJobId),
  'export.move': (value) =>
    hasExactKeys(value, ['id', 'index']) && isJobId(value.id) && isIntegerIn(value.index, 0, 1e6),
  'export.setPaused': (value) =>
    hasExactKeys(value, ['paused']) && typeof value.paused === 'boolean',
  'export.showFile': idRequest(isJobId),
  'export.playFile': idRequest(isJobId),
  'ffmpeg.status': isEmptyRequest,
  'ffmpeg.refresh': isEmptyRequest,
  'ffmpeg.configure': (value) =>
    hasExactKeys(value, ['token']) && (value.token === null || isOfferToken(value.token)),
  'ffmpeg.testEncoders': isEmptyRequest,
  'dialog.pickExecutable': isTitleRequest,
  'storage.usage': isEmptyRequest,
  'storage.clear': (value) =>
    hasExactKeys(value, ['kind']) && (value.kind === 'apiCache' || value.kind === 'exportTemp'),
  'exportWorker.next': isEmptyRequest,
  'exportWorker.progress': (value) =>
    hasExactKeys(value, ['id', 'progress']) && isJobId(value.id) && isProgress(value.progress),
  'exportWorker.writeFile': isWriteAtRequest,
  'exportWorker.restartFile': idRequest(isJobId),
  'exportWorker.writeAudio': isWriteAtRequest,
  'exportWorker.startFfmpeg': (value) =>
    hasExactKeys(value, ['id', 'format', 'threads']) &&
    isJobId(value.id) &&
    isRawFrameFormat(value.format) &&
    Number.isInteger(value.threads) &&
    (value.threads as number) >= 0 &&
    (value.threads as number) <= MAX_FFMPEG_THREADS,
  'exportWorker.writeFrames': (value) => {
    if (isPlainObject(value) && Object.hasOwn(value, 'sentAt')) {
      return (
        hasExactKeys(value, ['id', 'data', 'sentAt']) &&
        isJobId(value.id) &&
        isBytes(value.data, MAX_WRITE_BYTES) &&
        isNonNegativeNumber(value.sentAt)
      );
    }
    return (
      hasExactKeys(value, ['id', 'data']) &&
      isJobId(value.id) &&
      isBytes(value.data, MAX_WRITE_BYTES)
    );
  },
  'exportWorker.profile': (value) =>
    hasExactKeys(value, ['id', 'render']) && isJobId(value.id) && isProfileSide(value.render),
  'exportWorker.note': (value) =>
    hasExactKeys(value, ['id', 'message']) &&
    isJobId(value.id) &&
    isText(value.message, MAX_NOTE_LENGTH),
  'exportWorker.finish': (value) =>
    hasExactKeys(value, ['id', 'warnings', 'peakLimited']) &&
    isJobId(value.id) &&
    Array.isArray(value.warnings) &&
    value.warnings.length <= MAX_EXPORT_WARNINGS &&
    value.warnings.every((warning) => isText(warning, MAX_MESSAGE_LENGTH)) &&
    (value.peakLimited === null ||
      (hasExactKeys(value.peakLimited, ['reachedLufs', 'targetLufs']) &&
        Number.isFinite(value.peakLimited.reachedLufs) &&
        Number.isFinite(value.peakLimited.targetLufs))),
  'exportWorker.fail': (value) =>
    hasExactKeys(value, ['id', 'message']) &&
    isJobId(value.id) &&
    isText(value.message, MAX_MESSAGE_LENGTH),
};
