/** Pacing of the progress a library move reports. */

import type { MoveProgress } from '@ord/core';

/** At most one progress report per this many milliseconds (and one at the end of each phase). */
const PROGRESS_INTERVAL_MS = 100;

/** Paces the progress of one phase (see `MoveProgress`). */
export class PhaseReporter {
  #done = 0;
  #bytes = 0;
  #last = Number.NEGATIVE_INFINITY;
  readonly #phase: MoveProgress['phase'];
  readonly #total: number;
  readonly #totalBytes: number;
  readonly #listener: (progress: MoveProgress) => void;

  constructor(
    phase: MoveProgress['phase'],
    total: number,
    totalBytes: number,
    listener: (progress: MoveProgress) => void,
  ) {
    this.#phase = phase;
    this.#total = total;
    this.#totalBytes = totalBytes;
    this.#listener = listener;
  }

  /** One more file of `size` bytes. */
  step(size: number): void {
    this.#done++;
    this.#bytes += size;
    const now = performance.now();
    if (this.#done < this.#total && now - this.#last < PROGRESS_INTERVAL_MS) return;
    this.#last = now;
    this.#send();
  }

  /** The phase ended. */
  end(): void {
    if (this.#done === this.#total && this.#total > 0) return;
    this.#send();
  }

  #send(): void {
    this.#listener({
      phase: this.#phase,
      done: this.#done,
      total: this.#total,
      bytes: this.#bytes,
      totalBytes: this.#totalBytes,
    });
  }
}
