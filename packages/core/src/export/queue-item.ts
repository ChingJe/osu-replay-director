import type { ExportQueueItem } from '../api-export.ts';

/** Whether the job `item` has ended (done, failed or cancelled). */
export function isFinishedItem(item: Pick<ExportQueueItem, 'state'>): boolean {
  return item.state === 'done' || item.state === 'failed' || item.state === 'cancelled';
}
