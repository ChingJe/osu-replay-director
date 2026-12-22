import type { ExportFinishedItem, ExportQueueItem, ExportUnfinishedItem } from '../api-export.ts';

/** Whether the job `item` has ended (done, failed or cancelled). */
export function isFinishedItem(item: ExportQueueItem): item is ExportFinishedItem;
export function isFinishedItem(item: Pick<ExportQueueItem, 'state'>): boolean;
export function isFinishedItem(item: Pick<ExportQueueItem, 'state'>): boolean {
  return item.state === 'done' || item.state === 'failed' || item.state === 'cancelled';
}

/** Whether the job `item` has still to be made or is being made, and so carries its job. */
export function isUnfinishedItem(item: ExportQueueItem): item is ExportUnfinishedItem {
  return !isFinishedItem(item);
}

/**
 * Whether the job `item` failed only when its complete video was to get its name. The video is
 * the user's all the same: only removing this very item deletes it.
 */
export function hasUnnamedVideo(item: Pick<ExportQueueItem, 'state' | 'bytes'>): boolean {
  return item.state === 'failed' && item.bytes !== null;
}
