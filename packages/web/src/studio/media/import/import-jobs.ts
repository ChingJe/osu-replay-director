/**
 * The import jobs the page knows about: the files being copied, linked or converted into the
 * library, with how far each is (the main process reports at most four times a second) and what
 * to do when it ends. The Media tab lists the jobs under way with a bar and a Cancel; leaving the
 * studio does not stop them, and closing the application asks first.
 *
 * A job can end before the answer that names it arrives, so an end nobody waits for yet is kept
 * for a little while and given to whoever asks for it next.
 */

import type {
  AssetInfo,
  ImportDone,
  ImportProgress,
  ImportStage,
  IpcError,
  OrdBridge,
} from '@ord/core';
import { call, onEvent } from '../../../ipc.ts';

/** A job under way. */
export interface ImportJob {
  readonly jobId: string;
  /** The name of the file, for showing. */
  readonly name: string;
  /** What the job does with the file: copy it, convert it or link it ("Copy into library" of a link is a copy). */
  readonly kind: 'copy' | 'convert' | 'link';
  /** For "Copy into library": the key of the linked file the copy stands for. */
  readonly copyOf: string | null;
  /** What a conversion makes of the file ("HEVC HDR MOV → H.264 SDR MP4"); null for a job that does not convert. */
  readonly label: string | null;
  stage: ImportStage;
  ratio: number | null;
  remainingMs: number | null;
}

/** How a job ended. */
export interface ImportEnd {
  readonly job: ImportJob;
  readonly asset: AssetInfo | null;
  readonly error: IpcError | null;
  /** How fast this computer converted, pixels a second at the balanced quality, when the job told. */
  readonly speed: number | null;
}

const jobs = new Map<string, ImportJob>();
/** What changed in the jobs: `list` when one started or ended, `progress` when one moved on. */
type Change = 'list' | 'progress';
const listeners = new Set<(change: Change) => void>();
const waiting = new Map<string, (end: ImportEnd) => void>();
/** Ends that came before anybody asked for the job, with when. */
const early = new Map<string, { done: ImportDone; at: number }>();
/** How long an end that nobody asked for is kept, ms. */
const EARLY_MS = 30_000;

function changed(change: Change): void {
  for (const listener of listeners) listener(change);
}

/** Calls `listener` whenever a job starts or ends (`list`) or moves on (`progress`); returns the function that stops it. */
export function onImportsChanged(listener: (change: Change) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The jobs under way, in the order they were started. */
export function runningImports(): readonly ImportJob[] {
  return [...jobs.values()];
}

/** Cancels the job `jobId`; the end comes as an event. */
export async function cancelImport(jobId: string): Promise<void> {
  await call('media.cancelImport', { jobId });
}

function finish(done: ImportDone): void {
  const job = jobs.get(done.jobId);
  const callback = waiting.get(done.jobId);
  if (job === undefined || callback === undefined) {
    early.set(done.jobId, { done, at: Date.now() });
    for (const [id, entry] of early) if (Date.now() - entry.at > EARLY_MS) early.delete(id);
    return;
  }
  jobs.delete(done.jobId);
  waiting.delete(done.jobId);
  callback({ job, asset: done.asset, error: done.error, speed: done.speed });
  changed('list');
}

/**
 * Notes a job the main process started (`media.import`), and calls `onEnd` when it ends (once
 * the job has ended already, at once).
 */
export function trackImport(
  job: Omit<ImportJob, 'stage' | 'ratio' | 'remainingMs'>,
  onEnd: (end: ImportEnd) => void,
): void {
  jobs.set(job.jobId, { ...job, stage: 'queued', ratio: null, remainingMs: null });
  waiting.set(job.jobId, onEnd);
  const ended = early.get(job.jobId);
  if (ended !== undefined) {
    early.delete(job.jobId);
    finish(ended.done);
    return;
  }
  changed('list');
}

/** Starts listening to the main process's import events; returns the function that stops. */
export function listenToImports(ord: Pick<OrdBridge, 'on'> | undefined): () => void {
  const stopProgress = onEvent(ord, 'media.importProgress', (progress: ImportProgress) => {
    const job = jobs.get(progress.jobId);
    if (job === undefined) return;
    job.stage = progress.stage;
    job.ratio = progress.ratio;
    job.remainingMs = progress.remainingMs;
    changed('progress');
  });
  const stopDone = onEvent(ord, 'media.importDone', finish);
  return () => {
    stopProgress();
    stopDone();
  };
}
