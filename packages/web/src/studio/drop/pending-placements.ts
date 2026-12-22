/**
 * The places held for files that are still being copied or converted when they are dropped on the
 * timeline or the monitor. They are not part of the project or its history: they show where the
 * clips will be (hatched blocks on the tracks, a hatched box on the monitor) and give way to the
 * real clips when the files are ready, or are taken away when an import ends without a file.
 */

import type { LayoutRect } from '@ord/core';
import type { ImportJob } from '../../assets/import-jobs.ts';
import type { StudioState } from '../../project/studio-state.ts';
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

const byState = new WeakMap<StudioState, PendingPlacements>();

export class PendingPlacements {
  private entries: { readonly held: Pending; readonly whose: object }[] = [];
  private readonly listeners = new Set<() => void>();

  private readonly state: StudioState;

  private constructor(state: StudioState) {
    this.state = state;
  }

  /** The places held in the project of `state`, the same for a studio made again on it. */
  static of(state: StudioState): PendingPlacements {
    const known = byState.get(state) ?? new PendingPlacements(state);
    byState.set(state, known);
    return known;
  }

  /** Holds a place for a job, in the version of the project that is open now. */
  add(pending: Pending): void {
    this.entries = [...this.entries, { held: pending, whose: this.state.lineage }];
    this.changed();
  }

  /** Gives the place of the job `jobId` back. */
  remove(jobId: string): void {
    const kept = this.entries.filter(({ held }) => held.jobId !== jobId);
    if (kept.length === this.entries.length) return;
    this.entries = kept;
    this.changed();
  }

  /** The places held in the version that is open now, in the order they were added. */
  get all(): readonly Pending[] {
    const { lineage } = this.state;
    return this.entries.filter(({ whose }) => whose === lineage).map(({ held }) => held);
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
