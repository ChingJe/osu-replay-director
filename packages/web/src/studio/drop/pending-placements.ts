/**
 * The places held for files that are still being copied or converted when they are dropped on the
 * timeline or the monitor. They are not part of the project or its history: they show where the
 * clips will be (hatched blocks on the tracks, a hatched box on the monitor) and give way to the
 * real clips when the files are ready, or are taken away when an import ends without a file.
 */

import type { LayoutRect } from '@ord/core';
import type { ImportJob } from '../media/import/import-jobs.ts';
import type { PendingBlockView } from '../timeline/pending-view.ts';

/** One clip's place on the timeline. */
export interface PendingBlock {
  readonly lane: 'video' | 'audio';
  /** The track it goes on; null when the placing would make a new one. */
  readonly track: string | null;
  readonly start: number;
  readonly duration: number;
}

/** What is held for one import job. */
export interface Pending {
  readonly jobId: string;
  /** The file's name, for showing. */
  readonly name: string;
  readonly blocks: readonly PendingBlock[];
  /** Its box on the monitor, reference pixels; null for a file placed on the timeline. */
  readonly box: Readonly<LayoutRect> | null;
}

/** "Converting… 37 %": what a job under way says of itself. */
export function progressText(job: Pick<ImportJob, 'stage' | 'ratio'> | undefined): string {
  if (job === undefined) return 'Waiting…';
  const percent = job.ratio === null ? '' : ` ${Math.round(job.ratio * 100)} %`;
  switch (job.stage) {
    case 'queued':
      return 'Waiting…';
    case 'copying':
      return `Copying…${percent}`;
    case 'converting':
      return `Converting…${percent}`;
    case 'indexing':
      return 'Indexing…';
  }
}

export class PendingPlacements {
  private entries: Pending[] = [];
  private readonly listeners = new Set<() => void>();

  /** Holds a place for a job. */
  add(pending: Pending): void {
    this.entries = [...this.entries, pending];
    this.changed();
  }

  /** Gives the place of the job `jobId` back. */
  remove(jobId: string): void {
    const kept = this.entries.filter((entry) => entry.jobId !== jobId);
    if (kept.length === this.entries.length) return;
    this.entries = kept;
    this.changed();
  }

  /** The places held, in the order they were added. */
  get all(): readonly Pending[] {
    return this.entries;
  }

  /** Calls `listener` whenever a place is held or given back; returns the function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/** The blocks of `entries` for the timeline, with how far each job is (`jobs`: those under way). */
export function pendingBlockViews(
  entries: readonly Pending[],
  jobs: readonly ImportJob[],
): PendingBlockView[] {
  return entries.flatMap((entry) => {
    const job = jobs.find((candidate) => candidate.jobId === entry.jobId);
    return entry.blocks.map((block) => ({
      ...block,
      jobId: entry.jobId,
      name: entry.name,
      text: progressText(job),
      ratio: job?.ratio ?? null,
    }));
  });
}
