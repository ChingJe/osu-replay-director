/**
 * What the preview knows of the loudness the export will normalise the mix to: not measured, being
 * measured, or measured (the integrated loudness of the whole mix and the gain that brings it to
 * the target). The mix worker measures; the mixer shows this and asks for a new measure.
 */

import { normalizationResult } from '../../export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';

export type LoudnessReading =
  /** Nothing known yet: the mix is not normalised, or it was not measured for this project yet. */
  | { readonly state: 'none' }
  /** The preview has no sound (no audio output), so nothing can be measured; the export still normalises. */
  | { readonly state: 'unavailable' }
  /** `progress`: how much of the mix is measured, 0–1; null before the first block. */
  | { readonly state: 'measuring'; readonly progress: number | null }
  /**
   * `lufs` is -Infinity for a silent mix; `gainDb` is what the export multiplies the mix by;
   * `reachedLufs` is the level after that gain, and `limited` says the peak ceiling kept it from
   * the target.
   */
  | {
      readonly state: 'measured';
      readonly lufs: number;
      readonly gainDb: number;
      readonly reachedLufs: number;
      readonly limited: boolean;
    }
  | { readonly state: 'failed' };

/** The reading of a mix measured as `measure`, normalised to `target` LUFS (as the export does). */
export function measuredReading(measure: LoudnessMeasurement, target: number): LoudnessReading {
  const { gain, reachedLufs, limited } = normalizationResult(measure, target);
  return {
    state: 'measured',
    lufs: measure.integratedLufs,
    gainDb: 20 * Math.log10(gain),
    reachedLufs,
    limited,
  };
}

/** The loudness reading, kept for whoever shows it; `subscribe` is called on every change. */
export class LoudnessStatus {
  private current: LoudnessReading = { state: 'none' };
  private readonly listeners = new Set<() => void>();

  get reading(): LoudnessReading {
    return this.current;
  }

  set(reading: LoudnessReading): void {
    const before = this.current;
    if (JSON.stringify(before) === JSON.stringify(reading)) return;
    this.current = reading;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
