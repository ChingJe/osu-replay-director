/**
 * One run of the export queue: from an export queued while none waited to the moment none waits
 * or runs. It keeps the exports that were taken off the list meanwhile.
 */
import type { ExportProgress, ExportQueueItem } from '../api-export.ts';
import { isFinishedItem } from './queue-item.ts';

export type RunItem = Pick<ExportQueueItem, 'id' | 'title' | 'state' | 'error' | 'progress'>;
export type QueueRun = readonly RunItem[];

export const EMPTY_RUN: QueueRun = Object.freeze([]);

function toRunItem({ id, title, state, error, progress }: RunItem): RunItem {
  return { id, title, state, error, progress };
}

export function runIsOver(run: QueueRun): boolean {
  return run.every(isFinishedItem);
}

export function followRun(before: QueueRun, items: readonly RunItem[]): QueueRun {
  const unfinished = items.filter((item) => !isFinishedItem(item));
  const kept = runIsOver(before) && unfinished.length > 0 ? EMPTY_RUN : before;
  const listed = new Map(items.map((item) => [item.id, item]));
  const known = new Set(kept.map((item) => item.id));
  return [
    ...kept.map((item) => listed.get(item.id) ?? item),
    ...unfinished.filter((item) => !known.has(item.id)),
  ].map(toRunItem);
}

/** The exports done or failed since `before`; a cancelled one is not among them. */
export function endedSince(before: QueueRun, run: QueueRun): RunItem[] {
  const ended = new Set(before.filter(isFinishedItem).map((item) => item.id));
  return run.filter(
    (item) => (item.state === 'done' || item.state === 'failed') && !ended.has(item.id),
  );
}

export function withRunProgress(run: QueueRun, id: string, progress: ExportProgress): QueueRun {
  return run.map((item) => (item.id === id ? { ...item, progress } : item));
}

/** Share of the work done, 0–1 (the frames rendered); 0 before the video phase. */
export function progressShare(progress: ExportProgress | null): number {
  if (!progress || progress.frames === 0) return 0;
  if (progress.phase === 'finishing') return 1;
  return Math.min(1, progress.frame / progress.frames);
}

/** 0–1: each ended export counts as one, the running one by its frames. */
export function runShare(run: QueueRun): number {
  if (run.length === 0) return 0;
  const done = run.map((item) => {
    if (isFinishedItem(item)) return 1;
    return item.state === 'queued' ? 0 : progressShare(item.progress);
  });
  return done.reduce((sum, share) => sum + share, 0) / run.length;
}
