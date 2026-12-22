/**
 * What the preview remembers of the loudness it measured, for a project: the last few mixes'
 * measures by key (`LoudnessCache`), and the one the project file keeps. The file's measure is
 * what the sound is brought to the target with the moment the project opens; the measure of the
 * mix as it is replaces it once that is known.
 */

import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';
import type { StoredLoudness, StudioProject } from '../../project/project.ts';
import { LoudnessCache } from './loudness-cache.ts';

/** What the loudness of earlier mixes is kept in, across the preview hosts of a project. */
export interface LoudnessMemory {
  /** The measures of the last few mixes, by `mixKey`. */
  readonly cache: LoudnessCache;
  /**
   * The measure the project file holds: used for the gain at once, though the mix it was measured
   * for is not known to be the one now (the measure of the mix as it is replaces it).
   */
  readonly provisional: LoudnessMeasurement | null;
  /**
   * The last measure of a mix made or found in this session: what the sound was last brought to
   * the target with. A preview host made anew (the playback was rebuilt) starts from it, not from
   * the file's, which is older whenever a measure was made since it was saved.
   */
  readonly applied: LoudnessMeasurement | null;
  /** Called with each measure the worker made, to be kept in the project file. */
  keep(key: string, measure: LoudnessMeasurement): void;
}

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

/**
 * The memory of a project's loudness: its file's measure first, every new one kept to the file
 * while `heardAsMade` says that what is heard is the project's own sound.
 */
export function loudnessMemory(
  holder: LoudnessHolder,
  heardAsMade: () => boolean = () => true,
): LoudnessMemory {
  const cache = new LoudnessCache();
  let applied: LoudnessMeasurement | null = null;
  const stored = holder.project.loudness;
  if (stored !== null) cache.set(stored.key, measureOfStored(stored));
  return {
    cache,
    get provisional() {
      const kept = holder.project.loudness;
      return kept === null ? null : measureOfStored(kept);
    },
    get applied() {
      return applied;
    },
    keep(key, measure) {
      applied = measure;
      if (!heardAsMade()) return;
      const next = storedOf(key, measure);
      const kept = holder.project.loudness;
      if (kept?.key === next.key && kept.lufs === next.lufs && kept.peak === next.peak) return;
      holder.setLoudness(next);
    },
  };
}
