/**
 * Paces what one phase of the background computation tells the page: its progress at most
 * every 250 ms (and once more at the end), and that its list changed at most every 5 seconds
 * while values were added (and once more at the end when values were added since), so the page
 * rebuilds its lists a bounded number of times.
 */
import type { LibraryKind, PerformanceProgress } from '@ord/core';

export const PROGRESS_INTERVAL_MS = 250;
export const CHANGE_INTERVAL_MS = 5_000;

export interface PhaseEvents {
  onProgress(progress: PerformanceProgress): void;
  onChange(kinds: LibraryKind[]): void;
  now(): number;
}

export class PhaseReporter {
  readonly #phase: PerformanceProgress['phase'];
  readonly #total: number;
  readonly #events: PhaseEvents;
  readonly #kind: LibraryKind;
  #lastProgress = Number.NEGATIVE_INFINITY;
  #reported = -1;
  #lastChange: number;
  #added = false;

  /** Starts the phase: reports 0 of `total` at once. */
  constructor(phase: PerformanceProgress['phase'], total: number, events: PhaseEvents) {
    this.#phase = phase;
    this.#total = total;
    this.#events = events;
    this.#kind = phase === 'difficulties' ? 'songs' : 'replays';
    this.#lastChange = events.now();
    this.progress(0);
  }

  /** `done` items are finished; reported when the last report is old enough. */
  progress(done: number): void {
    const count = Math.min(done, this.#total);
    if (count <= this.#reported || count === this.#total) return;
    const now = this.#events.now();
    if (now - this.#lastProgress < PROGRESS_INTERVAL_MS && count !== 0) return;
    this.#lastProgress = now;
    this.#reported = count;
    this.#events.onProgress({ phase: this.#phase, done: count, total: this.#total });
  }

  /** Values were added to the list; it is reported as changed when the last report is old enough. */
  added(): void {
    this.#added = true;
    const now = this.#events.now();
    if (now - this.#lastChange < CHANGE_INTERVAL_MS) return;
    this.#lastChange = now;
    this.#added = false;
    this.#events.onChange([this.#kind]);
  }

  /**
   * Ends the phase: the final progress (`done === total`, also when the phase stopped early, as
   * when the helper stopped working: the page then stops showing it), and the last change.
   */
  finish(): void {
    if (this.#reported < this.#total) {
      this.#reported = this.#total;
      this.#events.onProgress({ phase: this.#phase, done: this.#total, total: this.#total });
    }
    if (this.#added) {
      this.#added = false;
      this.#events.onChange([this.#kind]);
    }
  }
}
