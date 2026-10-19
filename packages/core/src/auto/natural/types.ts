/** Types shared by the parts of the natural cursor. Positions are `[x, y]` pairs. */

import type { AutoCursorOptions } from '../auto-cursor.ts';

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
  /**
   * The cursor does not set off towards this object before this time, and
   * nothing earlier uses where it is: when it has appeared, plus a reaction
   * time (no foresight). -Infinity when it does not matter.
   */
  readonly notBefore: number;
}

export interface NaturalRun {
  readonly radius: number;
  readonly od: number;
  readonly objects: readonly NaturalObject[];
  /** The slider ball of object `k` (index into `objects`) at `time`, stacked. */
  readonly ballAt: (k: number, time: number) => Vec;
  /**
   * Where and when the cursor was left before the run (by an object the
   * style does not play). Null at the start of the map: the cursor then waits
   * on the first object from a second before it.
   */
  readonly start: { readonly t: number; readonly p: Vec } | null;
  /** Time of the object after the run, if any (a slider before it leaves in time). */
  readonly nextTime: number | null;
  /**
   * Whether the path ends resting a second after the last object. False when something else takes over the cursor
   * after the run: the path then ends where the last object leaves it.
   */
  readonly endHold: boolean;
  /**
   * When the object after the run (played without the style) may be
   * set off towards; the run rests after its last object until then. Null
   * when there is none, or at the end of the map.
   */
  readonly nextKnown: number | null;
  /** Beatmap milliseconds per real millisecond (DT): timings of the rest are in real time. */
  readonly clockRate: number;
  /** Spacing of the sample grid (usually 8 ms). */
  readonly interval: number;
}

export type NaturalOptions = Required<Omit<AutoCursorOptions, 'style'>>;

export interface NaturalPath {
  /** `[time, x, y]`, sorted by time, distinct times. */
  readonly moves: readonly [number, number, number][];
  /** Per object: 1, or less where the follow of a slider was tightened. */
  readonly followScale: readonly number[];
  /** Per object: when the style is done with it (click, leaving a slider, spinner end). */
  readonly leaves: readonly number[];
  /** Where and when the last object leaves the cursor. */
  readonly end: { readonly t: number; readonly p: Vec } | null;
  /** The continuous path. */
  readonly at: (time: number) => Vec;
}

/** How far (osu! px) a free move may leave the playfield. */
export const PLAYFIELD_MARGIN = 64;

/** What building a path needs besides the keypoints. */
export interface BuildContext {
  readonly run: NaturalRun;
  readonly options: NaturalOptions;
  /** Per object: the slider follow scale of this pass. */
  readonly followScale: readonly number[];
  readonly seed: number;
  /** `run.clockRate`, or 1 when that is not positive. */
  readonly rate: number;
}

/**
 * A rest after keypoint (t0, p0, v0): a quintic slow-down to `s` over
 * `ts` ms (0.4 of the way the velocity would carry: no going back), then a
 * drift towards `s + drift` (time constant `tau`) and the wander.
 */
export interface RestCurve {
  t0: number;
  p0: Vec;
  v0: Vec;
  ts: number;
  s: Vec;
  drift: Vec;
  tau: number;
  wander: { amp: number; ramp: number; f: number[]; ph: number[] } | null;
}

export interface Keypoint {
  t: number;
  p: Vec;
  v: Vec | null;
  /** The slider (its index) or spinner (`'s' + index`) being followed, or null. */
  chain: number | string | null;
  /** Object clicked at this keypoint, or -1. */
  hit: number;
  hold: boolean;
  leave?: boolean;
  side?: Vec;
  /**
   * The cursor sets off here from a rest that began at the keypoint
   * before (`key`: what keys its randomness, the object it rests after). The
   * position and velocity are those of the rest at this time, set once the
   * keypoint before has its velocity (`settleRest`).
   */
  rest?: { key: number; curve?: RestCurve };
  /** A slider's leave: when the keypoint before its head was (what the leave may know). */
  knownBy?: number;
  /**
   * The next object became known only after the move into here began
   * (so the velocity here is that of coming to rest): the move on starts
   * with less of it (`Segment.av`), as far as needed to keep that move
   * within half its bound.
   */
  lateNext?: boolean;
  /**
   * The velocity of a follow or spinning point (not the head or the
   * first spinning point); the segment bound leaves it alone.
   */
  fixedV?: boolean;
}
