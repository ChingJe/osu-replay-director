/**
 * Lookup of the timing state that is active at a given time.
 *
 * A `.osu` timing point line carries four independent pieces of state. As in
 * osu!lazer's `LegacyBeatmapDecoder` (Copyright (c) ppy Pty Ltd, MIT Licence)
 * they are split into four lists that are searched separately:
 *
 * - timing: beat length, set by uninherited (red) lines only;
 * - difficulty: slider velocity multiplier and whether sliders have ticks, set
 *   by every line (a red line resets them to 1 and to having ticks);
 * - sample: sample set, custom sample index and volume, set by every line;
 * - effect: kiai time, set by every line.
 */

import { clamp, partitionPoint } from '../math.ts';
import { SampleSet } from '../types.ts';
import { TimingPointEffects } from '../beatmap/types.ts';
import type { TimingPoint } from '../beatmap/types.ts';

export interface TimingSection {
  readonly time: number;
  /** Milliseconds per beat, clamped to 6..60000. */
  readonly beatLength: number;
  /** Beats per measure (the time signature's numerator); 4 when the file gives none or less than 1. */
  readonly meter: number;
}

export interface DifficultySection {
  readonly time: number;
  /** Slider velocity multiplier, clamped to 0.1..10. */
  readonly sliderVelocity: number;
  /** False where the beat length is NaN. */
  readonly sliderTicks: boolean;
}

export interface SampleSection {
  readonly time: number;
  /** `None` when the line does not name a set; the beatmap default applies then. */
  readonly sampleSet: SampleSet;
  /** Custom sample index; 0 means skin samples. */
  readonly sampleIndex: number;
  /** Volume 0-100. */
  readonly volume: number;
}

export interface EffectSection {
  readonly time: number;
  readonly kiai: boolean;
}

export interface TimingLookup {
  /** Sorted by time. */
  readonly timing: readonly TimingSection[];
  readonly difficulty: readonly DifficultySection[];
  readonly samples: readonly SampleSection[];
  readonly effects: readonly EffectSection[];
  /**
   * The red line in effect at `time`. Before the first red line the first one
   * applies; a beatmap without any gets a 60 BPM default.
   */
  timingPointAt(time: number): TimingSection;
  /** Slider velocity multiplier in effect at `time`; 1 before the first timing point. */
  sliderVelocityAt(time: number): number;
  /** Whether sliders that start at `time` have ticks; true before the first timing point. */
  sliderTicksAt(time: number): boolean;
  /**
   * Sample settings in effect at `time`. Before the first timing point the
   * first one applies.
   */
  samplePointAt(time: number): SampleSection;
  /** Whether kiai time is active at `time`; false before the first timing point. */
  kiaiAt(time: number): boolean;
}

const DEFAULT_BEAT_LENGTH = 1000;
const MIN_BEAT_LENGTH = 6;
const MAX_BEAT_LENGTH = 60000;
const MIN_SLIDER_VELOCITY = 0.1;
const MAX_SLIDER_VELOCITY = 10;

/**
 * How far past an object's time a timing point may sit and still supply its
 * sample settings. Stable looks hit sounds up slightly late so that a green
 * line placed a few milliseconds after an object still applies to it.
 */
export const SAMPLE_POINT_LENIENCY = 5;

const DEFAULT_TIMING: TimingSection = { time: 0, beatLength: DEFAULT_BEAT_LENGTH, meter: 4 };
const DEFAULT_SAMPLE: SampleSection = {
  time: 0,
  sampleSet: SampleSet.None,
  sampleIndex: 0,
  volume: 100,
};

/** Index of the last entry with `time <= t`, or -1 when there is none. */
function lastIndexAtOrBefore(list: readonly { time: number }[], time: number): number {
  return partitionPoint(list.length, (index) => list[index]!.time <= time) - 1;
}

/** Slider velocity multiplier encoded by a timing point's beat length. */
function sliderVelocityOf(point: TimingPoint): number {
  const velocity = point.beatLength < 0 ? 100 / -point.beatLength : 1;
  return clamp(velocity, MIN_SLIDER_VELOCITY, MAX_SLIDER_VELOCITY);
}

/**
 * Builds the lookup from timing points in file order. `timeOffset` is added to
 * every time (24 ms for formats before v5, otherwise 0).
 *
 * Lines that share a time are resolved the way stable and lazer do: among
 * consecutive lines with the same time a green line overrides a red one for
 * slider velocity, samples and kiai, the last green line wins over earlier ones and
 * the first red line wins over later ones. A later, non-adjacent group at the
 * same time replaces the earlier group's values.
 */
export function createTimingLookup(points: readonly TimingPoint[], timeOffset = 0): TimingLookup {
  const timingByTime = new Map<number, TimingSection>();
  const difficultyByTime = new Map<number, DifficultySection>();
  const sampleByTime = new Map<number, SampleSection>();
  const effectByTime = new Map<number, EffectSection>();

  let start = 0;
  while (start < points.length) {
    let end = start + 1;
    while (end < points.length && points[end]!.time === points[start]!.time) end++;

    let firstRed: TimingPoint | null = null;
    let lastGreen: TimingPoint | null = null;
    for (let i = start; i < end; i++) {
      const point = points[i]!;
      if (point.uninherited) firstRed ??= point;
      else lastGreen = point;
    }

    const time = points[start]!.time + timeOffset;
    if (firstRed) {
      timingByTime.set(time, {
        time,
        beatLength: clamp(firstRed.beatLength, MIN_BEAT_LENGTH, MAX_BEAT_LENGTH),
        meter: firstRed.meter >= 1 ? firstRed.meter : 4,
      });
    }
    const effective = (lastGreen ?? firstRed)!;
    difficultyByTime.set(time, {
      time,
      sliderVelocity: sliderVelocityOf(effective),
      sliderTicks: !Number.isNaN(effective.beatLength),
    });
    sampleByTime.set(time, {
      time,
      sampleSet: effective.sampleSet,
      sampleIndex: effective.sampleIndex,
      volume: effective.volume,
    });
    effectByTime.set(time, { time, kiai: (effective.effects & TimingPointEffects.Kiai) !== 0 });

    start = end;
  }

  const byTime = (a: { time: number }, b: { time: number }): number => a.time - b.time;
  const timing = [...timingByTime.values()].sort(byTime);
  const difficulty = [...difficultyByTime.values()].sort(byTime);
  const samples = [...sampleByTime.values()].sort(byTime);
  const effects = [...effectByTime.values()].sort(byTime);

  return {
    timing,
    difficulty,
    samples,
    effects,
    timingPointAt(time) {
      const index = lastIndexAtOrBefore(timing, time);
      return timing[index] ?? timing[0] ?? DEFAULT_TIMING;
    },
    sliderVelocityAt(time) {
      const index = lastIndexAtOrBefore(difficulty, time);
      return difficulty[index]?.sliderVelocity ?? 1;
    },
    sliderTicksAt(time) {
      const index = lastIndexAtOrBefore(difficulty, time);
      return difficulty[index]?.sliderTicks ?? true;
    },
    samplePointAt(time) {
      const index = lastIndexAtOrBefore(samples, time);
      return samples[index] ?? samples[0] ?? DEFAULT_SAMPLE;
    },
    kiaiAt(time) {
      const index = lastIndexAtOrBefore(effects, time);
      return effects[index]?.kiai ?? false;
    },
  };
}
