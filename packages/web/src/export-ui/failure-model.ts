/** Which failed exports the user has not looked at yet, and what one notice says of them. */
import { EMPTY_RUN, endedSince, followRun, runIsOver } from '@ord/core';
import type { ExportQueueItem, QueueRun, RunItem } from '@ord/core';

export interface FailureWatch {
  readonly run: QueueRun;
  /** The ids of the failed exports in the list that were not looked at, of earlier runs too. */
  readonly unseen: ReadonlySet<string>;
}

export interface FailureNotice {
  readonly text: string;
  /** The export the notice leads to. */
  readonly id: string;
}

export const NOTHING_FAILED: FailureWatch = { run: EMPTY_RUN, unseen: new Set() };

export function failureReason(item: Pick<ExportQueueItem, 'error'>): string {
  return item.error ?? 'The export failed.';
}

function noticeOf(ended: readonly RunItem[], { run, unseen }: FailureWatch): FailureNotice | null {
  const failed = run.filter((item) => item.state === 'failed');
  const done = run.filter((item) => item.state === 'done').length;
  const all = done + failed.length;
  const [first] = failed;
  if (first === undefined || ended.length === 0) return null;
  const next = failed.find((item) => unseen.has(item.id));
  if (runIsOver(run) && all > 1 && next !== undefined) {
    const rest =
      failed.length === 1
        ? `“${first.title}” was not: ${failureReason(first)}`
        : `${failed.length} were not.`;
    return { text: `${done} of ${all} videos exported. ${rest}`, id: next.id };
  }
  const last = ended.findLast((item) => item.state === 'failed');
  if (last === undefined) return null;
  return { text: `“${last.title}” was not exported: ${failureReason(last)}`, id: last.id };
}

/** The watch after the queue came to list `items`, and what is said of it; null for nothing. */
export function watchFailures(
  before: FailureWatch,
  items: readonly ExportQueueItem[],
): { watch: FailureWatch; notice: FailureNotice | null } {
  const run = followRun(before.run, items);
  const ended = endedSince(before.run, run);
  const listed = new Set(items.map((item) => item.id));
  const failed = ended.filter((item) => item.state === 'failed').map((item) => item.id);
  const unseen = new Set([...before.unseen, ...failed].filter((id) => listed.has(id)));
  const watch = { run, unseen };
  return { watch, notice: noticeOf(ended, watch) };
}
