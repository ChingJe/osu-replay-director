import { describe, expect, it } from 'vitest';
import {
  NATURAL_PRESETS,
  NATURAL_PRESET_IDS,
  naturalAnticipation,
  sameNaturalTuning,
  withNaturalAnticipation,
} from '../src/auto/natural/presets.ts';
import {
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_RANGES,
  normalizeNaturalTuning,
} from '../src/auto/natural/tuning.ts';
import type { NaturalTuning } from '../src/auto/natural/tuning.ts';

// The natural cursor's presets, and the helpers around them.

const tuned = (fields: Partial<NaturalTuning>): NaturalTuning =>
  normalizeNaturalTuning({ ...NATURAL_TUNING_DEFAULTS, ...fields });

describe('the presets', () => {
  it('are within the ranges, and the conservative one is the defaults', () => {
    for (const id of NATURAL_PRESET_IDS) {
      expect(normalizeNaturalTuning(NATURAL_PRESETS[id]), id).toEqual(NATURAL_PRESETS[id]);
    }
    expect(NATURAL_PRESETS.conservative).toEqual(NATURAL_TUNING_DEFAULTS);
  });

  it('are told apart, and any change makes a custom tuning', () => {
    const presetOf = (tuning: NaturalTuning) =>
      NATURAL_PRESET_IDS.filter((id) => sameNaturalTuning(tuning, NATURAL_PRESETS[id]));
    for (const id of NATURAL_PRESET_IDS) {
      expect(presetOf(NATURAL_PRESETS[id])).toEqual([id]);
      // A copy that went through storage is the same preset.
      expect(presetOf(JSON.parse(JSON.stringify(NATURAL_PRESETS[id])))).toEqual([id]);
    }
    expect(presetOf(tuned({ scatter: 1.2 }))).toEqual([]);
    expect(presetOf(tuned({ kindBias: [1, 1, 1, 2] }))).toEqual([]);
    expect(presetOf({ ...NATURAL_PRESETS.loose, leanTime: 30 })).toEqual([]);
  });

  it('count differences under a thousandth of a range as none (slider rounding)', () => {
    const [lo, hi] = NATURAL_TUNING_RANGES.waitActivity;
    const nudge = 0.0005 * (hi - lo);
    expect(sameNaturalTuning(tuned({ waitActivity: 1 + nudge }), NATURAL_TUNING_DEFAULTS)).toBe(
      true,
    );
    expect(sameNaturalTuning(tuned({ waitActivity: 1 + 3 * nudge }), NATURAL_TUNING_DEFAULTS)).toBe(
      false,
    );
  });
});

describe('the anticipation setting', () => {
  it('runs from the defaults to as players do, and reads back', () => {
    const none = withNaturalAnticipation(NATURAL_TUNING_DEFAULTS, 0);
    expect(none.progressCap).toBeCloseTo(0.6, 12);
    expect(none.nearAway).toBe(0);
    const all = withNaturalAnticipation(NATURAL_TUNING_DEFAULTS, 1);
    expect(all.progressCap).toBeCloseTo(0.9, 12);
    expect(all.nearAway).toBe(2);
    expect(naturalAnticipation(withNaturalAnticipation(NATURAL_TUNING_DEFAULTS, 0.4))).toBeCloseTo(
      0.4,
      12,
    );
    expect(withNaturalAnticipation(NATURAL_TUNING_DEFAULTS, 7).progressCap).toBeCloseTo(0.9, 12);
    expect(withNaturalAnticipation(NATURAL_TUNING_DEFAULTS, Number.NaN).nearAway).toBe(0);
    // Caps below the setting's range read as none of it.
    expect(naturalAnticipation(tuned({ progressCap: 0.4 }))).toBe(0);
    expect(naturalAnticipation(NATURAL_PRESETS.players)).toBeCloseTo(1, 12);
  });
});
