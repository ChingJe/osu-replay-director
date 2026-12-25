/**
 * The export queue's file: its items with what the queue needs to clean up after them (the
 * folder the video went to, the `.part` and audio files a job may have left), and whether it is
 * paused. Written atomically after every change; read back leniently: a missing or damaged file
 * is an empty queue, and an entry that is not a valid item (a job `parseExportJob` rejects, an
 * unknown state) is given apart from the items, as it is. The files an entry names are deleted later, so a `.part` file that
 * is not one is read as none; the audio file is checked by the queue, which knows its folder.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  EXPORT_JOB_VERSION,
  MAX_EXPORT_WARNINGS,
  NEWEST_EXPORT_JOB_VERSION,
  isLaterVersion,
  parseExportJob,
} from '@ord/core';
import { YOUTUBE_FILES_KEPT, isFinishedItem } from '@ord/core';
import type {
  ExportFinishedItem,
  ExportItemFields,
  ExportJob,
  ExportProgress,
  ExportQueueItem,
  ExportState,
  ExportUnfinishedItem,
  PeakLimitedLoudness,
} from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isFiniteNumber, isRecord, isString } from '../fs/json-guards.ts';
import { isLink } from '../fs/reachable.ts';

const STORE_VERSION = 1;

/** The versions of the jobs this version reads. */
const CURRENT_VERSIONS: readonly unknown[] = [EXPORT_JOB_VERSION, NEWEST_EXPORT_JOB_VERSION];

const STATES: readonly ExportState[] = [
  'queued',
  'running',
  'cancelling',
  'done',
  'failed',
  'cancelled',
];
/** The states of a job that has not finished (its video is still to be made, or being made). */
const UNFINISHED_STATES: readonly ExportState[] = ['queued', 'running', 'cancelling'];
const PHASES: readonly string[] = ['preparing', 'audio', 'video', 'finishing'];
/** The end of every `.part` file the queue writes (see `OutputFile`). */
const PART_FILE_SUFFIX = '.mp4.part';

/**
 * An item as the queue keeps it while it changes state: the job is there until the item ends,
 * and `settle` takes it away. (`ExportQueueItem` says it in the type for what leaves the queue.)
 */
export interface StoredItem extends ExportItemFields {
  state: ExportState;
  job?: ExportJob;
}

/** `item` as the protocol shows it: a copy, which carries the job only while it is unfinished. */
export function toQueueItem(item: StoredItem): ExportQueueItem {
  const copy = {
    ...item,
    progress: item.progress && { ...item.progress },
    warnings: [...item.warnings],
    peakLimited: item.peakLimited && { ...item.peakLimited },
  };
  if (isFinishedItem(item)) {
    delete copy.job;
    return copy as ExportFinishedItem;
  }
  if (copy.job === undefined) throw new Error(`Export ${item.id} has lost its job.`);
  return copy as ExportUnfinishedItem;
}

/** Ends `item` in `state`: it no longer needs its job, which is about 27 KB. */
export function settle(item: StoredItem, state: ExportFinishedItem['state']): void {
  item.state = state;
  delete item.job;
}

/** One item of the queue with its files. */
export interface QueueEntry {
  item: StoredItem;
  /** The folder the video is written to (absolute); null until the job starts. */
  folder: string | null;
  /** The `.part` file the job may have left (absolute); null when there is none. */
  partFile: string | null;
  /** The ffmpeg path's raw audio (absolute); null when there is none. */
  audioFile: string | null;
  /** What the finished item tells of its thumbnail and text (`QueuedYoutube`). */
  youtubeWarning?: string;
}

export interface StoredQueue {
  entries: QueueEntry[];
  paused: boolean;
  /**
   * How many jobs that had not finished were dropped because an earlier version of the job format
   * made them (finished ones are dropped too, and not counted; their videos stay where they are).
   */
  droppedOldJobs?: number;
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function nullableString(value: unknown): value is string | null {
  return value === null || isString(value);
}

function readProgress(value: unknown): ExportProgress | null {
  if (!isRecord(value)) return null;
  const { phase, frame, frames, renderFps, etaSeconds } = value;
  if (!PHASES.includes(phase as string) || !isFiniteNumber(frame) || !isFiniteNumber(frames)) {
    return null;
  }
  if (!nullableNumber(renderFps) || !nullableNumber(etaSeconds)) return null;
  return {
    phase: phase as ExportProgress['phase'],
    frame,
    frames,
    renderFps,
    etaSeconds,
    ...(value.softwareRetry === true ? { softwareRetry: true as const } : {}),
  };
}

/** Whether the item `value` is a job of an earlier format version. */
function isOldJob(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value.job)) return false;
  const { version } = value.job;
  return typeof version === 'number' && version < EXPORT_JOB_VERSION;
}

function isUnfinishedOldJob(value: unknown): boolean {
  return isOldJob(value) && UNFINISHED_STATES.includes(value.state as ExportState);
}

function isLaterEntry(value: unknown): boolean {
  return (
    isRecord(value) &&
    isRecord(value.item) &&
    isRecord(value.item.job) &&
    (isLaterVersion(value.item.job.version, NEWEST_EXPORT_JOB_VERSION) ||
      (CURRENT_VERSIONS.includes(value.item.job.version) &&
        isString(value.item.state) &&
        !STATES.includes(value.item.state as ExportState)))
  );
}

function readItem(value: unknown): StoredItem | null {
  if (!isRecord(value)) return null;
  const { id, job, title, state, fileName, error, queuedAt, startedAt, finishedAt, bytes } = value;
  if (!isString(id) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  if (!isString(title) || !isString(fileName) || !STATES.includes(state as ExportState)) {
    return null;
  }
  if (!nullableString(error) || !isFiniteNumber(queuedAt)) return null;
  if (!nullableNumber(startedAt) || !nullableNumber(finishedAt) || !nullableNumber(bytes)) {
    return null;
  }
  const kept = YOUTUBE_FILES_KEPT.find((files) => files === value.youtubeFiles);
  const fields = {
    id,
    title,
    progress: readProgress(value.progress),
    fileName,
    error,
    queuedAt,
    startedAt,
    finishedAt,
    bytes,
    // A damaged file may lack them or hold something else.
    warnings: readWarnings(value.warnings),
    peakLimited: readPeakLimited(value.peakLimited),
    ...(kept === undefined ? {} : { youtubeFiles: kept }),
  };
  // A job in the file is read by the same check as ever, for a finished item too: one this
  // version cannot read refuses the item. A finished item is then kept without it
  // (files written by earlier versions hold it), and an unfinished one needs it.
  const parsed = job === undefined ? null : parseExportJob(job);
  if (parsed !== null && !('job' in parsed)) return null;
  const item: StoredItem = { ...fields, state: state as ExportState };
  if (isFinishedItem(item)) return item;
  if (parsed === null || !('job' in parsed)) return null;
  item.job = parsed.job;
  return item;
}

/** The peak-limited loudness of a stored item; null when absent or damaged. */
function readPeakLimited(value: unknown): PeakLimitedLoudness | null {
  if (!isRecord(value)) return null;
  const { reachedLufs, targetLufs } = value;
  return isFiniteNumber(reachedLufs) && isFiniteNumber(targetLufs)
    ? { reachedLufs, targetLufs }
    : null;
}

/** The warnings of a stored item: those that are text, at most `MAX_EXPORT_WARNINGS`. */
function readWarnings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isString).slice(0, MAX_EXPORT_WARNINGS);
}

/**
 * A `.part` file as the queue records one: absolute and ending in `.mp4.part`. Anything else is
 * not one of the queue's files (an edited or damaged queue file) and is forgotten, so that the
 * clean-ups never delete it.
 */
function readPartFile(value: string | null): string | null {
  return value !== null && path.isAbsolute(value) && value.endsWith(PART_FILE_SUFFIX)
    ? value
    : null;
}

function readEntry(value: unknown): QueueEntry | null {
  if (!isRecord(value)) return null;
  const item = readItem(value.item);
  const { folder, partFile, audioFile, youtubeWarning } = value;
  if (!item || !nullableString(folder) || !nullableString(partFile)) return null;
  if (!nullableString(audioFile)) return null;
  return {
    item,
    folder,
    partFile: readPartFile(partFile),
    audioFile,
    ...(isString(youtubeWarning) ? { youtubeWarning } : {}),
  };
}

/** A queue file as it was read; its queue is empty unless it is `read`. */
export interface QueueFile extends StoredQueue {
  /** `later`: a newer version wrote it. `unread`: it is there, and cannot be read now. */
  state: 'read' | 'missing' | 'later' | 'damaged' | 'unread';
  /** The entries of a `read` file whose jobs a newer version made, as they are in it. */
  laterEntries: unknown[];
  /** The other entries of a `read` file that are not valid (nor of an earlier job format), as they are in it. */
  unknownEntries: unknown[];
  droppedOldJobs: number;
  error?: unknown;
}

export async function readQueue(file: string): Promise<QueueFile> {
  const nothing = {
    entries: [],
    paused: false,
    droppedOldJobs: 0,
    laterEntries: [],
    unknownEntries: [],
  };
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT' && !(await isLink(file));
    return missing ? { ...nothing, state: 'missing' } : { ...nothing, state: 'unread', error };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ...nothing, state: 'damaged' };
  }
  if (isRecord(data) && isLaterVersion(data.version, STORE_VERSION)) {
    return { ...nothing, state: 'later' };
  }
  if (!isRecord(data) || data.version !== STORE_VERSION || !Array.isArray(data.entries)) {
    return { ...nothing, state: 'damaged' };
  }
  const entries: QueueEntry[] = [];
  const laterEntries: unknown[] = [];
  const unknownEntries: unknown[] = [];
  const ids = new Set<string>();
  let droppedOldJobs = 0;
  for (const value of data.entries) {
    if (isLaterEntry(value)) {
      laterEntries.push(value);
      continue;
    }
    // A job of an earlier format is not converted: it is dropped, and the user is told how many
    // of those had still to be made.
    if (isRecord(value) && isUnfinishedOldJob(value.item)) droppedOldJobs++;
    const entry = readEntry(value);
    if (!entry && !(isRecord(value) && isOldJob(value.item))) unknownEntries.push(value);
    if (!entry || ids.has(entry.item.id)) continue;
    ids.add(entry.item.id);
    entries.push(entry);
  }
  const paused = data.paused === true;
  return { state: 'read', entries, paused, droppedOldJobs, laterEntries, unknownEntries };
}

export function queueText(entries: readonly unknown[], paused: boolean): string {
  return `${JSON.stringify({ version: STORE_VERSION, paused, entries })}\n`;
}

export function writeQueue(file: string, queue: StoredQueue): Promise<void> {
  return writeFileAtomic(file, queueText(queue.entries, queue.paused));
}
