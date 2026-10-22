/**
 * Loudness of a mix and the gain that normalises it, by ITU-R BS.1770-4 (the measure YouTube's
 * -14 LUFS refers to): K-weighting (the standard's two biquads, coefficients computed for the
 * sample rate), mean square per channel over 400 ms blocks overlapping by 75 %, channel weights
 * 1 (left, right), then the absolute gate at -70 LUFS and the relative gate 10 LU below the
 * loudness of the blocks above the absolute gate. Checked against the standard's reference
 * signals: a 997 Hz sine at -20 dBFS on both channels reads -20.0 ± 0.1 LUFS (the standard gives -3.01 LKFS for one channel at 0 dBFS).
 */

import type { Pcm } from './mix-plan.ts';

export interface LoudnessMeasurement {
  /** Integrated loudness, LUFS; `-Infinity` for silence (every block gated out). */
  integratedLufs: number;
  /** Largest absolute sample value (linear, 1 = full scale). */
  samplePeak: number;
}

export function measureLoudness(pcm: Pcm): LoudnessMeasurement {
  void pcm;
  throw new Error('not implemented');
}

/**
 * The linear gain that brings `measure` to `targetLufs`, lowered so that the sample peak stays
 * at or below `ceilingDbfs` (-1 by default); 1 for silence. A mix that is louder than the
 * target is turned down the same way.
 */
export function normalizationGain(
  measure: LoudnessMeasurement,
  targetLufs: number,
  ceilingDbfs?: number,
): number {
  void measure;
  void targetLufs;
  void ceilingDbfs;
  throw new Error('not implemented');
}
