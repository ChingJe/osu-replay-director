/**
 * The export queue's file: its items with what the queue needs to clean up after them (the
 * folder the video went to, the `.part` and audio files a job may have left), and whether it is
 * paused. Written atomically after every change; read back leniently: a missing or damaged file
 * is an empty queue, and an entry that is not a valid item (a job `parseExportJob` rejects, an
 * unknown state) is dropped. The files an entry names are deleted later, so a `.part` file that
 * is not one is read as none; the audio file is checked by the queue, which knows its folder.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { EXPORT_JOB_VERSION, MAX_EXPORT_WARNINGS, parseExportJob } from '@ord/core';
import type { ExportProgress, ExportQueueItem, ExportState, PeakLimitedLoudness } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isFiniteNumber, isRecord, isString } from '../fs/json-guards.ts';

const STORE_VERSION = 1;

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

/** One item of the queue with its files. */
export interface QueueEntry {
  item: ExportQueueItem;
  /** The folder the video is written to (absolute); null until the job starts. */
  folder: string | null;
  /** The `.part` file the job may have left (absolute); null when there is none. */
  partFile: string | null;
  /** The ffmpeg path's raw audio (absolute); null when there is none. */
  audioFile: string | null;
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

/** Whether the item `value` is a job of an earlier format version that has not finished. */
function isUnfinishedOldJob(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.job)) return false;
  const { version } = value.job;
  return (
    typeof version === 'number' &&
    version < EXPORT_JOB_VERSION &&
    UNFINISHED_STATES.includes(value.state as ExportState)
  );
}

function readItem(value: unknown): ExportQueueItem | null {
  if (!isRecord(value)) return null;
  const { id, job, title, state, fileName, error, queuedAt, startedAt, finishedAt, bytes } = value;
  if (!isString(id) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const parsed = parseExportJob(job);
  if (!('job' in parsed)) return null;
  if (!isString(title) || !isString(fileName) || !STATES.includes(state as ExportState)) {
    return null;
  }
  if (!nullableString(error) || !isFiniteNumber(queuedAt)) return null;
  if (!nullableNumber(startedAt) || !nullableNumber(finishedAt) || !nullableNumber(bytes)) {
    return null;
  }
  return {
    id,
    job: parsed.job,
    title,
    state: state as ExportState,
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
  };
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
  const { folder, partFile, audioFile } = value;
  if (!item || !nullableString(folder) || !nullableString(partFile)) return null;
  if (!nullableString(audioFile)) return null;
  return { item, folder, partFile: readPartFile(partFile), audioFile };
}

/** The saved queue; empty when the file is missing or unreadable. */
export async function readQueue(file: string): Promise<StoredQueue> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return { entries: [], paused: false, droppedOldJobs: 0 };
  }
  if (!isRecord(data) || data.version !== STORE_VERSION || !Array.isArray(data.entries)) {
    return { entries: [], paused: false, droppedOldJobs: 0 };
  }
  const entries: QueueEntry[] = [];
  const ids = new Set<string>();
  let droppedOldJobs = 0;
  for (const value of data.entries) {
    // A job of an earlier format is not converted: it is dropped, and the user is told how many
    // of those had still to be made.
    if (isRecord(value) && isUnfinishedOldJob(value.item)) droppedOldJobs++;
    const entry = readEntry(value);
    if (!entry || ids.has(entry.item.id)) continue;
    ids.add(entry.item.id);
    entries.push(entry);
  }
  return { entries, paused: data.paused === true, droppedOldJobs };
}

export function writeQueue(file: string, queue: StoredQueue): Promise<void> {
  return writeFileAtomic(
    file,
    `${JSON.stringify({ version: STORE_VERSION, paused: queue.paused, entries: queue.entries })}\n`,
  );
}
