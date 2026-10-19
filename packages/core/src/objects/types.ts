/**
 * Processed, playable beatmap data: what gameplay, rendering and audio work
 * with. Produced by `processBeatmap` from the raw parser output.
 *
 * All times are beatmap time in milliseconds (already including the +24 ms
 * shift of formats before v5). All positions are osu! pixels on the 512x384
 * playfield.
 *
 * Everything is read-only: objects share nothing mutable with the parser
 * output, but consumers must keep their own state elsewhere.
 */

import type { SampleSet, Vec2 } from '../types.ts';
import type { BreakPeriod } from '../beatmap/types.ts';
import type { SliderPath } from './slider-path.ts';
import type { TimingLookup } from './timing.ts';

/** A sample set that has been resolved and is therefore never `None`. */
export type ResolvedSampleSet = Exclude<SampleSet, 0>;

/**
 * Everything needed to pick and play the hit sounds of one object or slider
 * edge, with inheritance from timing points and beatmap defaults resolved.
 */
export interface HitSoundInfo {
  /** Raw `HitSoundFlags` bits. The normal sound always plays when 0. */
  readonly hitSound: number;
  /** Sample set of `hitnormal`. */
  readonly normalSet: ResolvedSampleSet;
  /** Sample set of `hitwhistle`, `hitfinish` and `hitclap`. */
  readonly additionSet: ResolvedSampleSet;
  /**
   * Custom sample index: 0 = skin only, 1 = beatmap file without a number,
   * 2 and above = beatmap file with that number.
   */
  readonly index: number;
  /** Volume 0-100. */
  readonly volume: number;
  /** Custom sample file named by the object, replacing the normal sound; empty when unused. */
  readonly filename: string;
}

interface HitObjectBase {
  /** Index in `ProcessedBeatmap.hitObjects`. */
  readonly index: number;
  /** Start time. */
  readonly time: number;
  /** End time; equals `time` for circles. */
  readonly endTime: number;
  /** Position as placed by the mapper, before stacking. For sliders this is the head. */
  readonly position: Readonly<Vec2>;
  /** Position at `endTime` before stacking (differs from `position` only for sliders). */
  readonly endPosition: Readonly<Vec2>;
  /**
   * Stack level: positive moves up-left, negative down-right. Spinners are
   * never moved; the old stacking algorithm (formats before v6) can still
   * assign them a height, which is bookkeeping only.
   */
  readonly stackHeight: number;
  /** Offset to add to any unstacked position of this object. Always zero for spinners. */
  readonly stackOffset: Readonly<Vec2>;
  /** `position + stackOffset`: where the object is drawn and judged. */
  readonly stackedPosition: Readonly<Vec2>;
  /** `endPosition + stackOffset`. */
  readonly stackedEndPosition: Readonly<Vec2>;
  /**
   * True when this object starts a new combo, whether by its own flag, by
   * being the first object or by following a spinner. Always false for spinners.
   */
  readonly newCombo: boolean;
  /** The new-combo flag as the file sets it, also on spinners. */
  readonly newComboFlag: boolean;
  /** 1-based number shown on the object. */
  readonly comboNumber: number;
  /**
   * Running colour counter. The colour is
   * `colours[comboColourIndex % colours.length]`, see `comboColourOf`. The
   * first combo has the value 1, so `Combo1` is used last, as in stable.
   */
  readonly comboColourIndex: number;
  /** True when the next object starts a new combo, or there is no next object. */
  readonly lastInCombo: boolean;
  /**
   * Hit sound of the object. For sliders it describes the body (slide sound
   * and ticks); the sounds of head, repeats and tail are in `edgeSounds`.
   */
  readonly hitSound: HitSoundInfo;
}

export interface HitCircle extends HitObjectBase {
  readonly kind: 'circle';
}

export type SliderEventKind = 'head' | 'tick' | 'repeat' | 'tail';

/** One scoring point of a slider. */
export interface SliderEvent {
  readonly kind: SliderEventKind;
  /**
   * Time at which the event is judged. For the tail this is the judgement
   * time, which is earlier than the slider's `endTime`.
   */
  readonly time: number;
  /**
   * Index of the span (traversal) the event belongs to, starting at 0. A
   * repeat belongs to the span it ends.
   */
  readonly spanIndex: number;
  /**
   * Where on the path the event sits: 0 = head end, 1 = far end. For the tail
   * this is the path end the slider finishes on, not where the ball is at the
   * judgement time.
   */
  readonly pathProgress: number;
  /** Position including the slider's stack offset. */
  readonly stackedPosition: Readonly<Vec2>;
}

export interface Slider extends HitObjectBase {
  readonly kind: 'slider';
  /** Path relative to `position` (add `stackedPosition` for screen positions). */
  readonly path: SliderPath;
  /** Number of traversals of the path: 1 = no repeat. */
  readonly slides: number;
  /** Speed of the ball in osu! pixels per millisecond. */
  readonly velocity: number;
  /** Distance between ticks in osu! pixels. */
  readonly tickDistance: number;
  /** Duration of one traversal. */
  readonly spanDuration: number;
  /** `endTime - time`. */
  readonly duration: number;
  /** Time at which the tail is judged: `max(time + duration / 2, endTime - 36)`. */
  readonly tailJudgeTime: number;
  /**
   * All scoring points sorted by `time`: the head, every tick and repeat, and
   * the tail. Each one is worth one combo.
   *
   * The tail is not necessarily the last entry: its judgement time is up to
   * 36 ms before the slider ends, so it can sort before a late tick, and on
   * very short sliders before a repeat. Find it by `kind`, not by position.
   */
  readonly events: readonly SliderEvent[];
  /**
   * Hit sounds of the head, each repeat and the tail: `slides + 1` entries.
   * The entry for a slider event is: head -> 0, repeat -> `spanIndex + 1`,
   * tail -> `slides`. Ticks have no entry; they use `hitSound`.
   */
  readonly edgeSounds: readonly HitSoundInfo[];
}

export interface Spinner extends HitObjectBase {
  readonly kind: 'spinner';
}

export type HitObject = HitCircle | Slider | Spinner;

export interface ProcessedDifficulty {
  /**
   * Settings after clamping to the ranges stable enforces (lazer's
   * Difficulty Adjust may go beyond them).
   */
  readonly circleSize: number;
  readonly approachRate: number;
  readonly overallDifficulty: number;
  readonly hpDrainRate: number;
  readonly sliderMultiplier: number;
  readonly sliderTickRate: number;
  /** Hit object radius in osu! pixels. */
  readonly radius: number;
  /** Time before an object's start at which it begins to appear. */
  readonly preempt: number;
  /** Duration of the fade-in that starts at `time - preempt`. */
  readonly fadeIn: number;
}

export interface ProcessedBeatmap {
  readonly formatVersion: number;
  /** Milliseconds added to every time of the file: 24 for formats before v5, otherwise 0. */
  readonly timeOffset: number;
  /** Difficulty with the mods' changes (HR, EZ, DA) applied. */
  readonly difficulty: ProcessedDifficulty;
  /**
   * The settings of the file before any mod changed them, clamped like
   * `difficulty`. Stable's ScoreV1 difficulty multiplier is computed from
   * these, whatever the mods.
   */
  readonly baseDifficulty: ProcessedDifficulty;
  readonly timing: TimingLookup;
  readonly breaks: readonly Readonly<BreakPeriod>[];
  /** Sorted by start time; objects with equal times keep their file order. */
  readonly hitObjects: readonly HitObject[];
  /** Combo of a full combo: circles, spinners and every slider event. */
  readonly maxCombo: number;
}
