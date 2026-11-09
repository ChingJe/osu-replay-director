/**
 * What the preview remembers of the loudness it measured, for a project: the last few mixes'
 * measures by key (`LoudnessCache`), and the one the project file keeps. The file's measure is
 * what the sound is brought to the target with the moment the project opens; the measure of the
 * mix as it is replaces it once that is known.
 */

import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';
import type { StoredLoudness, StudioProject } from '../../project/project.ts';
import { LoudnessCache } from './loudness-cache.ts';
import type { LoudnessMemory } from './preview-mix.ts';

/** The measure a project file keeps, as the measure (null is a silent mix). */
export function measureOfStored(stored: StoredLoudness): LoudnessMeasurement {
  return {
    integratedLufs: stored.lufs === null ? Number.NEGATIVE_INFINITY : stored.lufs,
    samplePeak: stored.peak,
  };
}

/** The measure of the mix with `key`, as a project file keeps it. */
export function storedOf(key: string, measure: LoudnessMeasurement): StoredLoudness {
  return {
    key,
    lufs: Number.isFinite(measure.integratedLufs) ? measure.integratedLufs : null,
    peak: measure.samplePeak,
  };
}

/** The studio's state as far as the memory needs it. */
export interface LoudnessHolder {
  readonly project: Pick<StudioProject, 'loudness'>;
  setLoudness(loudness: StoredLoudness): void;
}

/** The memory of a project's loudness: its file's measure first, every new one kept to the file. */
export function loudnessMemory(holder: LoudnessHolder): LoudnessMemory {
  const cache = new LoudnessCache();
  const stored = holder.project.loudness;
  if (stored !== null) cache.set(stored.key, measureOfStored(stored));
  return {
    cache,
    get provisional() {
      const kept = holder.project.loudness;
      return kept === null ? null : measureOfStored(kept);
    },
    keep(key, measure) {
      const next = storedOf(key, measure);
      const kept = holder.project.loudness;
      if (kept?.key === next.key && kept.lufs === next.lufs && kept.peak === next.peak) return;
      holder.setLoudness(next);
    },
  };
}
