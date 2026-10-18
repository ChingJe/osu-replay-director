/**
 * Resolution of hit sound settings: an object's own values, falling back to
 * the timing point in effect and then to the beatmap default.
 */

import { SampleSet } from '../types.ts';
import type { SampleSection } from './timing.ts';
import type { HitSoundInfo, ResolvedSampleSet } from './types.ts';

export interface HitSoundSource {
  /** Raw hit sound flags. */
  hitSound: number;
  /** `None` inherits from the timing point. */
  normalSet: SampleSet;
  /** `None` inherits from `normalSet`. */
  additionSet: SampleSet;
  /** 0 inherits from the timing point. */
  index: number;
  /** 0 inherits from the timing point. */
  volume: number;
  filename: string;
}

/**
 * @param samplePoint Timing point sample settings in effect for the sound.
 * @param beatmapSampleSet `SampleSet` of the beatmap's `[General]` section.
 */
export function resolveHitSound(
  source: HitSoundSource,
  samplePoint: SampleSection,
  beatmapSampleSet: SampleSet,
): HitSoundInfo {
  const inherited: ResolvedSampleSet =
    samplePoint.sampleSet !== SampleSet.None
      ? samplePoint.sampleSet
      : beatmapSampleSet !== SampleSet.None
        ? beatmapSampleSet
        : SampleSet.Normal;
  const normalSet = source.normalSet !== SampleSet.None ? source.normalSet : inherited;
  const additionSet = source.additionSet !== SampleSet.None ? source.additionSet : normalSet;

  return {
    hitSound: source.hitSound,
    normalSet,
    additionSet,
    index: source.index > 0 ? source.index : samplePoint.sampleIndex,
    volume: source.volume > 0 ? source.volume : samplePoint.volume,
    filename: source.filename,
  };
}
