/**
 * The adjustable trade-offs of Auto's `'natural'` cursor: how far it gets
 * towards an object before it appears, how its jumps curve and leave a
 * hit, how busy its waits are, how loosely it follows a slider, and so on.
 *
 * The defaults (`NATURAL_TUNING_DEFAULTS`) are the style as it is without
 * options. Every field changes how the cursor travels; the scatter fields
 * (`scatter`, `streamScatter`) also move where it presses, but never
 * further than 0.85 radii from the centre (`PRESS_REACH` in `aim.ts`), and
 * no field changes when it presses. So the presses stay within the limits
 * that keep every object a 300 with full combo, and the generator checks
 * the result where options could add up (see `follow.ts`). So each range is bounded for a picture that stays
 * plausible, not for the judgement. The same seed and tuning always give
 * the same motion, and a part of a map computed alone matches the whole.
 *
 * Most fields multiply a measured value (1 keeps it); `progressCap`,
 * `nearAway`, `jumpArc` and `leanTime` are values of their own.
 */

import { PRESS_REACH } from './aim.ts';
import { SLACK_MEAN } from './style.ts';

/** How the natural cursor's trade-offs are set (see the module comment). */
export interface NaturalTuning {
  /**
   * Waiting for an object that is far away: the most of the way (share)
   * the cursor gets towards it before it may correct (once it appears).
   */
  readonly progressCap: number;
  /**
   * Waiting by an object that is already near: how much further (radii)
   * the cursor may wander from it than where it was left (0: never further).
   */
  readonly nearAway: number;
  /** Irregular sideways arcs on jumps: 0 none, 1 about the size of players' arcs. */
  readonly jumpArc: number;
  /** How widely the way out of a hit turns towards the side the way in carries on to (factor). */
  readonly departureSpread: number;
  /** How often waits move (factor); more also favours restless waits over still ones. */
  readonly waitActivity: number;
  /** The slack the slider follow leaves the ball (factor of the seed's own). */
  readonly followSlack: number;
  /** The share of each kind of wait (factors): stay, shift, glide, restless. */
  readonly kindBias: readonly [stay: number, shift: number, glide: number, restless: number];
  /** How much a resting hand creeps (factor). */
  readonly restMotion: number;
  /** How far restless waits wander (factor). */
  readonly restlessRange: number;
  /** The speed a jump arrives at its hit with (factor); never faster than it leaves. */
  readonly arriveSpeed: number;
  /** The speed a jump leaves its hit with (factor). */
  readonly departSpeed: number;
  /** How widely hits scatter about the centre (factor); presses stay well inside the circle. */
  readonly scatter: number;
  /** The wobble of the cursor in streams (factor). */
  readonly streamJitter: number;
  /** How widely hits scatter in streams (factor). */
  readonly streamScatter: number;
  /** How long (real ms) before leaving a slider the cursor leans towards the next object, at most. */
  readonly leanTime: number;
}

/** The fields of `NaturalTuning` that hold one number. */
export type NaturalTuningScalar = Exclude<keyof NaturalTuning, 'kindBias'>;

export const NATURAL_TUNING_DEFAULTS: NaturalTuning = Object.freeze({
  progressCap: 0.6,
  nearAway: 0,
  jumpArc: 0,
  departureSpread: 1,
  waitActivity: 1,
  followSlack: 1,
  kindBias: Object.freeze([1, 1, 1, 1]) as unknown as NaturalTuning['kindBias'],
  restMotion: 1,
  restlessRange: 1,
  arriveSpeed: 1,
  departSpeed: 1,
  scatter: 1,
  streamJitter: 1,
  streamScatter: 1,
  leanTime: 40,
});

/**
 * The range of each field, `[least, most]`. Why each is bounded where it is:
 *
 * - `progressCap` below 0.95 leaves the last move to the object room to
 *   happen; below 0.3 the cursor hardly sets off.
 * - `nearAway` keeps the wait inside the playfield margin and within
 *   sight of the object.
 * - `jumpArc`, `departureSpread`, `arriveSpeed` and `departSpeed` only
 *   change the shape and the speed between presses; past these the paths
 *   loop or flick.
 * - `waitActivity`, `restMotion` and `restlessRange` stay within the
 *   waiting area and players' top speed for each move's length.
 * - `followSlack` and `leanTime` are checked against the slider's
 *   tracking; the follow tightens itself where a check would fail.
 * - `scatter` and `streamScatter`: the press is kept inside the circle
 *   whatever the scatter.
 */
export const NATURAL_TUNING_RANGES: Readonly<
  Record<NaturalTuningScalar | 'kindBias', readonly [number, number]>
> = Object.freeze({
  progressCap: [0.3, 0.95],
  nearAway: [0, 3],
  jumpArc: [0, 1.5],
  departureSpread: [0.3, 2.5],
  waitActivity: [0.25, 4],
  followSlack: [0.4, 1.6],
  kindBias: [0.1, 5],
  restMotion: [0, 2.5],
  restlessRange: [0.4, 1.8],
  arriveSpeed: [0.3, 1.6],
  departSpeed: [0.5, 1.4],
  scatter: [0.3, 1.8],
  streamJitter: [0, 2.5],
  streamScatter: [0.4, 1.8],
  leanTime: [0, 80],
});

/**
 * Where players are on each field, in the field's own units: the 10th
 * percentile, the median and the 90th percentile, measured on top players'
 * replays (for the factors, players' measures over the cursor's own at 1).
 * For a settings screen to show beside each option.
 *
 * - `progressCap`: the most of the way players get towards an object
 *   before it appears.
 * - `nearAway`: how much further (radii) they wander from an object that
 *   is already near.
 * - `followSlack`: their slack behind a slider's ball (0.79 to 1.01 radii)
 *   over the cursor's.
 * - `leanTime`: how long (ms) before a short slider's end they leave its
 *   ball (21 ms on sliders of 250 to 500 ms, the 10th percentile here).
 * - The rest: the spread from player to player of what the field scales.
 */
export const NATURAL_TUNING_PLAYERS: Readonly<
  Record<NaturalTuningScalar, readonly [number, number, number]>
> = Object.freeze({
  progressCap: [0.12, 0.53, 0.89],
  nearAway: [0.07, 2.28, 6.94],
  jumpArc: [0.5, 1, 1.5],
  departureSpread: [1.4, 2, 2.5],
  waitActivity: [0.53, 1, 1.9],
  followSlack: [0.93, 1.06, 1.19],
  restMotion: [0.5, 1, 1.8],
  restlessRange: [0.9, 1.4, 1.8],
  arriveSpeed: [0.6, 0.8, 1.1],
  departSpeed: [0.75, 0.92, 1.1],
  scatter: [0.9, 1, 1.1],
  streamJitter: [0.8, 1, 1.3],
  streamScatter: [0.85, 1, 1.15],
  leanTime: [21, 37, 60],
});

/**
 * How players' waits are shared among the kinds (in the order of
 * `NaturalTuning.kindBias`: stay, shift, glide, restless), and the share of
 * waits of 2.5 s or more that are restless.
 */
export const NATURAL_WAIT_KINDS_PLAYERS = Object.freeze({
  shares: Object.freeze([0.09, 0.24, 0.37, 0.3]) as readonly [number, number, number, number],
  restlessOfLong: 0.7,
});

/**
 * Fixed limits and reference values of the style that an options panel
 * explains alongside the tuning: no option changes them.
 */
export const NATURAL_LIMITS = Object.freeze({
  /** The furthest (radii) any press is from the centre of its circle or slider head. */
  pressReach: PRESS_REACH,
  /** Players' slack behind a slider's ball on average (radii), which `followSlack` scales. */
  slackMean: SLACK_MEAN,
});

/** The names of those fields (`NaturalTuningScalar`), in the order of the defaults. */
export const NATURAL_TUNING_SCALARS = (
  Object.keys(NATURAL_TUNING_DEFAULTS) as (keyof NaturalTuning)[]
).filter((key): key is NaturalTuningScalar => key !== 'kindBias');

const inRange = (value: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(hi, Math.max(lo, value))
    : fallback;

/**
 * A full tuning from `value`: each field that is a finite number clamped
 * to its range (see `NATURAL_TUNING_RANGES`), anything else (missing, not
 * a number, unknown fields) the default.
 */
export function normalizeNaturalTuning(value: unknown): NaturalTuning {
  const source = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const result: Record<string, unknown> = {};
  for (const key of NATURAL_TUNING_SCALARS) {
    result[key] = inRange(source[key], NATURAL_TUNING_RANGES[key], NATURAL_TUNING_DEFAULTS[key]);
  }
  const bias = Array.isArray(source.kindBias) ? (source.kindBias as unknown[]) : [];
  result.kindBias = NATURAL_TUNING_DEFAULTS.kindBias.map((fallback, k) =>
    inRange(bias[k], NATURAL_TUNING_RANGES.kindBias, fallback),
  );
  return result as unknown as NaturalTuning;
}
