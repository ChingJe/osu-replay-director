/**
 * The loudness the preview has measured, by the key of the mix it was measured for
 * (`mixKey`): the last few are kept, so that going back to a mix measured a moment ago (undo,
 * switching normalisation off and on) needs no new measure.
 */

import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';

/** How many mixes' measures are kept. */
export const LOUDNESS_CACHE_SIZE = 8;

export class LoudnessCache {
  /** In the order of last use, oldest first (a `Map` keeps the order its keys were set in). */
  private readonly entries = new Map<string, LoudnessMeasurement>();
  private readonly size: number;

  constructor(size: number = LOUDNESS_CACHE_SIZE) {
    this.size = size;
  }

  /** The measure kept for `key`, which counts as used now; undefined for none. */
  get(key: string): LoudnessMeasurement | undefined {
    const found = this.entries.get(key);
    if (found === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, found);
    return found;
  }

  /** Keeps `measure` for `key`; the one unused the longest goes when there are too many. */
  set(key: string, measure: LoudnessMeasurement): void {
    this.entries.delete(key);
    this.entries.set(key, measure);
    while (this.entries.size > this.size) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get count(): number {
    return this.entries.size;
  }
}
