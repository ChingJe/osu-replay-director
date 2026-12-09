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
