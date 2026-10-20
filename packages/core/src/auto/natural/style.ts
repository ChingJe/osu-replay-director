/**
 * A seed's style: the habits one player keeps through a whole play and
 * another does differently, drawn once per seed from how they vary from
 * player to player (measured per replay on top players).
 *
 * - The bow of a jump depends a little on its direction on screen (the
 *   wrist turns the pen about a pivot), largest for some direction; pooled
 *   over players it is largest moving left on screen (about 175 degrees),
 *   the players' own directions spread about 70 degrees around it. A
 *   player also bows slightly more to one side overall (about 0.01 of the
 *   distance either way, standard deviation).
 * - Waiting (see `idle`), some players are far more active than others
 *   (active 0.07 to 0.57 of the time, 10th to 90th percentile), creep
 *   more or less between, and stop dead more or less often (repeating the
 *   position exactly in 0.05 to 0.69 of the frames). About half of them
 *   sometimes circle the cursor, and those that do, always the same way
 *   round.
 * - At hits, some players carry more speed than others, turn more or less
 *   of the way there, and are fastest earlier or later in their jumps
 *   (players' averages of the fastest point: 0.42 to 0.59 of the move).
 * - Their pen or mouse reports 133 to 1000 times a second (see `sample`).
 */

import { P_STYLE, gauss, naturalRandom } from './random.ts';

export interface NaturalStyle {
  /** The bow by direction: `pivotAmp * cos(direction - pivotPhase)`, plus `bowBias` (shares of the distance; left of the motion positive, y down). */
  readonly pivotAmp: number;
  readonly pivotPhase: number;
  readonly bowBias: number;
  /** How active the cursor is while waiting (1 typical; the quiet stretches are shorter by it). */
  readonly activity: number;
  /** How fast (px per real ms, spread per axis) the cursor creeps in quiet stretches. */
  readonly drift: number;
  /** Share of the longer quiet stretches in which it stops dead (no tremor). */
  readonly liftShare: number;
  /** Share of the active stretches that circle (0 for players who do not circle). */
  readonly circleShare: number;
  /** Which way the circles go (screen y down: true is anticlockwise on screen). */
  readonly circleCcw: boolean;
  /** Speed at hits (factor) and how far the direction has turned there (added share): see `hitVelocity`. */
  readonly flow: number;
  readonly turnedBias: number;
  /** Added to the time warp of flowing moves (see `planGap`). */
  readonly warpShift: number;
  /** Real ms between the reports of the pen or mouse (1000, 200 or 133 a second). */
  readonly reportPeriod: number;
}

/** The bow by direction (median amplitude) and to one side (standard deviation), shares of the distance. */
const PIVOT_AMP = 0.016;
const BOW_BIAS = 0.01;
const POOLED_PHASE = (175 * Math.PI) / 180;
/** Waiting: the spread (log) of the activity, the creep (median), the share stopping dead (its largest, and the power of a uniform draw), the share of players who circle and of their active stretches circling (median). */
const ACTIVITY_SPREAD = 0.9;
const DRIFT = 0.05;
const LIFT_MOST = 0.9;
const LIFT_POWER = 1.5;
const CIRCLERS = 0.5;
const CIRCLE_SHARE = 0.1;
const PHASE_SPREAD = (70 * Math.PI) / 180;

/** The style of `seed` (draws with index -1). */
export function naturalStyle(seed: number): NaturalStyle {
  const circles = naturalRandom(seed, -1, P_STYLE, 20) < CIRCLERS;
  return {
    pivotAmp: PIVOT_AMP * Math.exp(0.45 * gauss(seed, -1, P_STYLE, 0)),
    pivotPhase: POOLED_PHASE + PHASE_SPREAD * gauss(seed, -1, P_STYLE, 1),
    bowBias: BOW_BIAS * gauss(seed, -1, P_STYLE, 2),
    activity: Math.exp(ACTIVITY_SPREAD * gauss(seed, -1, P_STYLE, 3)),
    drift: DRIFT * Math.exp(0.6 * gauss(seed, -1, P_STYLE, 4)),
    liftShare: LIFT_MOST * naturalRandom(seed, -1, P_STYLE, 24) ** LIFT_POWER,
    circleShare: circles ? CIRCLE_SHARE * (0.5 + naturalRandom(seed, -1, P_STYLE, 21)) : 0,
    circleCcw: naturalRandom(seed, -1, P_STYLE, 22) < 0.5,
    flow: Math.exp(0.3 * gauss(seed, -1, P_STYLE, 5)),
    turnedBias: 0.12 * gauss(seed, -1, P_STYLE, 6),
    warpShift: 0.12 * gauss(seed, -1, P_STYLE, 7),
    reportPeriod: reportPeriodOf(naturalRandom(seed, -1, P_STYLE, 23)),
  };
}

/** The longest time (real ms) between a pen's reports: a 133 Hz tablet. */
export const LONGEST_REPORT_PERIOD = 7.5;

/** A mouse or a fast tablet for some players, a 200 or 133 Hz tablet for most. */
function reportPeriodOf(u: number): number {
  return u < 0.3 ? 1 : u < 0.8 ? 5 : LONGEST_REPORT_PERIOD;
}
