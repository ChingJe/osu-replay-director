/**
 * Raw parsed representation of a `.osu` file.
 *
 * These types hold what the file says, with defaults filled in for missing
 * values. Nothing here is derived gameplay data: slider paths, durations,
 * stacking, combo numbering and difficulty conversions are computed elsewhere
 * on top of these structures.
 */

import type { Rgb, SampleSet, Vec2 } from '../types.ts';

export interface BeatmapGeneral {
  /** Path relative to the beatmap folder, with `/` separators. */
  audioFilename: string;
  /** Milliseconds of silence before the audio starts. */
  audioLeadIn: number;
  /** Time in the audio (integer ms) where the song preview starts; -1 when not set. */
  previewTime: number;
  /** Beatmap-wide default sample set. */
  sampleSet: SampleSet;
  stackLeniency: number;
  /** 0 = osu!standard, 1 = taiko, 2 = catch, 3 = mania. */
  mode: number;
}

export interface BeatmapMetadata {
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  /** The mapper. */
  creator: string;
  /** Difficulty name. */
  version: string;
  /**
   * The difficulty's and its set's ids on the osu! website (`BeatmapID`, `BeatmapSetID`); null
   * when the file gives none (an unsubmitted beatmap gives -1 or 0). Absent where the metadata
   * does not come from a parsed `.osu` file.
   */
  beatmapId?: number | null;
  beatmapSetId?: number | null;
}

export interface BeatmapDifficulty {
  hpDrainRate: number;
  circleSize: number;
  overallDifficulty: number;
  /** Equals `overallDifficulty` when the file does not specify it. */
  approachRate: number;
  sliderMultiplier: number;
  sliderTickRate: number;
}

export interface BeatmapBackground {
  /** Path relative to the beatmap folder, with `/` separators. */
  filename: string;
  xOffset: number;
  yOffset: number;
}

export interface BreakPeriod {
  startTime: number;
  endTime: number;
}

/** The video a beatmap plays behind its objects. */
export interface BeatmapVideo {
  /** File name as written in the `.osu` file (any case, forward slashes). */
  filename: string;
  /** Beatmap time at which the video's first frame is shown, ms; negative starts it before the beatmap. */
  offset: number;
}

export interface BeatmapEvents {
  background: BeatmapBackground | null;
  /** The last usable `Video` event; null for none. */
  video: BeatmapVideo | null;
  breaks: BreakPeriod[];
}

/** Bit flags of the timing point `effects` field. */
export const TimingPointEffects = {
  Kiai: 1,
  OmitFirstBarLine: 8,
} as const;

/** One line of `[TimingPoints]`, in file order and with raw values. */
export interface TimingPoint {
  time: number;
  /**
   * Uninherited points: milliseconds per beat.
   * Inherited points: negative inverse slider velocity percentage (-100 = 1x), or NaN, which
   * leaves the velocity at 1x and takes the ticks away from sliders.
   */
  beatLength: number;
  meter: number;
  sampleSet: SampleSet;
  /** Custom sample index; 0 means skin samples. */
  sampleIndex: number;
  /** Sample volume, 0-100. */
  volume: number;
  /** True for a red line (sets BPM), false for a green line (inherited). */
  uninherited: boolean;
  /** Raw bit flags, see {@link TimingPointEffects}. */
  effects: number;
}

export interface BeatmapColours {
  /** `Combo1`..`ComboN` in ascending index order; empty when the map defines none. */
  combo: Rgb[];
  sliderBorder: Rgb | null;
  sliderTrackOverride: Rgb | null;
}

/** Bit flags of a hit object's `hitSound` field. A value of 0 plays the normal sound only. */
export const HitSoundFlags = {
  Normal: 1,
  Whistle: 2,
  Finish: 4,
  Clap: 8,
} as const;

/** The `normalSet:additionSet:index:volume:filename` tail of a hit object. */
export interface HitSample {
  /** Sample set of the normal sound; `None` inherits from the timing point. */
  normalSet: SampleSet;
  /** Sample set of whistle/finish/clap; `None` inherits from `normalSet`. */
  additionSet: SampleSet;
  /** Custom sample index; 0 inherits from the timing point. */
  index: number;
  /** Volume 0-100; 0 inherits from the timing point. */
  volume: number;
  /** Custom sample filename; empty when unused. */
  filename: string;
}

/** Sample sets of one slider edge (head, each repeat, tail). */
export interface SliderEdgeSet {
  normalSet: SampleSet;
  additionSet: SampleSet;
}

export type SliderCurveType = 'L' | 'P' | 'B' | 'C';

/** A stretch of a slider's curve that is of one type. */
export interface SliderCurveSegment {
  type: SliderCurveType;
  /** The degree of a B-spline (`B3`); absent for a plain bezier and for the other types. */
  degree?: number;
  /**
   * Control points exactly as listed in the file. The first segment starts at the head, which is
   * not among them; each later one starts at its own first point, where the one before ends.
   */
  points: Vec2[];
}

interface HitObjectBase {
  /** Position in osu! pixels (playfield is 512x384). For sliders this is the head. */
  x: number;
  y: number;
  /** Start time in milliseconds. */
  time: number;
  /** True when the new-combo bit is set in the file. */
  newCombo: boolean;
  /** Number of extra combo colours to skip when this object starts a new combo. */
  comboColourSkip: number;
  /** Raw bit flags, see {@link HitSoundFlags}. */
  hitSound: number;
  hitSample: HitSample;
}

export interface HitCircleData extends HitObjectBase {
  kind: 'circle';
}

export interface SliderData extends HitObjectBase {
  kind: 'slider';
  /** Never empty; more than one segment only from format v128 on. */
  curve: SliderCurveSegment[];
  /** Number of traversals of the path: 1 = no repeat. Always >= 1. */
  slides: number;
  /** Visual length in osu! pixels. 0 means the file did not specify one. */
  length: number;
  /**
   * Hit sound flags per edge, always `slides + 1` entries. Edges the file does
   * not list fall back to the slider's own `hitSound`.
   */
  edgeSounds: number[];
  /**
   * Sample sets per edge, always `slides + 1` entries. Edges the file does not
   * list fall back to the slider's own `hitSample` sets.
   */
  edgeSets: SliderEdgeSet[];
}

export interface SpinnerData extends HitObjectBase {
  kind: 'spinner';
  endTime: number;
}

export type HitObjectData = HitCircleData | SliderData | SpinnerData;

export interface Beatmap {
  /** The `osu file format vN` number. */
  formatVersion: number;
  general: BeatmapGeneral;
  metadata: BeatmapMetadata;
  difficulty: BeatmapDifficulty;
  events: BeatmapEvents;
  timingPoints: TimingPoint[];
  colours: BeatmapColours;
  /** Circles, sliders and spinners in file order. Other object types are dropped. */
  hitObjects: HitObjectData[];
}
