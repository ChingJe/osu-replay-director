/** Types shared by the parts of the natural cursor. Positions are `[x, y]` pairs. */

import type { NaturalStyle } from './style.ts';
import type { AutoKeyStyle } from '../auto-cursor.ts';
import type { NaturalTuning } from '../natural-tuning.ts';

export type Vec = [number, number];

export interface NaturalObject {
  readonly kind: 'circle' | 'slider' | 'spinner';
  /** Index in the whole beatmap: keys the random streams. */
  readonly index: number;
  /** Start and end time. */
  readonly t: number;
  readonly end: number;
  /** Stacked position. */
  readonly x: number;
  readonly y: number;
  /** Stacked end position (sliders; the position otherwise). */
  readonly ex: number;
  readonly ey: number;
  /**
   * Sliders: the last scoring point, the later of the tail judgement and
   * every tick and repeat (a tick of the last span, or the repeat of a very
   * short span, can come after the tail judgement). `end` otherwise.
   */
  readonly last: number;
  /** Times of the slider's scoring points in (t, last], and `last + 1`. */
  readonly checks: readonly number[];
  /** Number of spans (sliders; 1 otherwise). */
  readonly slides: number;
  /** When the object starts to fade in. */
  readonly appear: number;
  /** Spinners: the half rotations a 300 needs (0 otherwise). */
  readonly halfSpins: number;
}

export interface NaturalRun {
  readonly radius: number;
  /**
   * The largest timing error (beatmap ms) that is still a 300 under the
   * rules Auto plays for.
   */
  readonly window300: number;
  readonly objects: readonly NaturalObject[];
  /**
   * The slider ball of object `k` (index into `objects`) at `time`, stacked,
   * as it moves along the path: the cursor follows it.
   */
  readonly ballAt: (k: number, time: number) => Vec;
  /**
   * Every place the game may take that ball to be when it checks the
   * tracking at `time`, by the rules it may play under: the exact ball, and
   * stable's (moving along straight pieces with whole-millisecond times, up
   * to a millisecond ahead, with chords of its own on a perfect circle).
   * The press on a slider head keeps within reach of each.
   */
  readonly checkedBallsAt: (k: number, time: number) => readonly Vec[];
  /**
   * Where and when the cursor was left before the run (by an object the
   * style does not play). Null at the start of the map: the cursor then
   * starts in the middle of the playfield.
   */
  readonly start: { readonly t: number; readonly p: Vec } | null;
  /**
   * The object after the run (played without the style): when it is
   * pressed and with which key. Null when there is none.
   */
  readonly next: { readonly t: number; readonly key: 0 | 1 } | null;
  /** When each key is let go by the objects before the run (-Infinity when free). */
  readonly keysFreeAt: readonly [number, number];
  /** Whether the path ends resting a second after the last object (the end of the map). */
  readonly endHold: boolean;
  /** Beatmap milliseconds per real millisecond (DT): the model's timings are in real time. */
  readonly clockRate: number;
}

export interface NaturalOptions {
  readonly seed: number;
  readonly keys: AutoKeyStyle;
  /** Filled in and within its ranges (see `normalizeNaturalTuning`). */
  readonly tuning: NaturalTuning;
}

/** A key press of the style: which object, when, which key, and when it is let go. */
export interface NaturalPress {
  /** Index into the run's objects. */
  readonly object: number;
  readonly time: number;
  readonly key: 0 | 1;
  readonly release: number;
}

export interface NaturalPath {
  /** `[time, x, y]`, sorted by time, distinct times. */
  readonly moves: readonly [number, number, number][];
  /** One per object, in order. */
  readonly presses: readonly NaturalPress[];
  /** Per object: when the style is done with it (click, leaving a slider, spinner end). */
  readonly leaves: readonly number[];
  /** Where and when the last object leaves the cursor. */
  readonly end: { readonly t: number; readonly p: Vec } | null;
  /** The continuous path (without the tremor). */
  readonly at: (time: number) => Vec;
}

/** A part of the path: a function of time on [t0, t1]. */
export interface Piece {
  readonly t0: number;
  readonly t1: number;
  readonly at: (time: number) => Vec;
  /** Waiting for the next object (see `planWait`), not moving towards it. */
  readonly waiting?: boolean;
  /** Spans in which the position stops dead, without even the tremor (see `planWait`). */
  readonly still?: readonly (readonly [number, number])[];
}

/** Position and velocity (px per beatmap ms) at a time. */
export interface State {
  readonly t: number;
  readonly p: Vec;
  readonly v: Vec;
}

/** What building the path needs. */
export interface Context {
  readonly run: NaturalRun;
  readonly seed: number;
  /** `run.clockRate`, or 1 when that is not positive. */
  readonly rate: number;
  /** The seed's style (see `naturalStyle`) with the tuning's factors applied (see `tunedStyle`). */
  readonly style: NaturalStyle;
  readonly tuning: NaturalTuning;
}
