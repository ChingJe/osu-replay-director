/**
 * A seed's style: one virtual player, the habits it keeps through a whole
 * play, drawn once per seed from how players differ.
 *
 * Measured per player from recorded plays of top players (53 players with
 * two or more replays, 204 replays, most players two to four):
 * the average of each habit per player, its spread from player to player
 * and how the habits go together (correlations), taken as a normal
 * distribution:
 *
 * - how much slack it leaves a slider ball (the leash that moves as little
 *   as the player's cursor did: 0.79 to 1.01 radii, 10th to 90th
 *   percentile; a little less here, where the leash also goes part of the
 *   ball's way, see `follow.ts`);
 * - which way it leaves a hit: towards the side the way in carries on to,
 *   by 4 degrees on average (0 to 12 by player);
 * - when its jumps are fastest (0.44 to 0.57 of the move);
 * - how fast it leaves a hit (0.26 to 0.55 of the move's mean speed in the
 *   first frame);
 * - how widely its hits scatter (0.25 to 0.31 radii per axis).
 *
 * Players with more slack also leave faster (correlation 0.51) and scatter
 * more (0.31). Waiting (see `waits/plan.ts`), each kind is more or less common
 * from player to player (up to 0.36, 0.46, 0.57 and 0.40 of the waits at
 * the 90th percentile), some keep more active, and about half sometimes
 * circle the cursor, always the same way round. Their pen or mouse reports
 * 133 to 1000 times a second (see `sample`).
 */

import type { NaturalTuning } from '../natural-tuning.ts';
import { P_STYLE, gauss, naturalRandom } from './random.ts';

export interface NaturalStyle {
  /** The leash's slack on a slider (radii), how far ahead (real ms) it looks and how much (real ms) its path is smoothed. */
  readonly slack: number;
  readonly followAhead: number;
  readonly followSmooth: number;
  /** How far (radians) the way out of a hit turns towards the side the way in carries on to. */
  readonly carry: number;
  /** Speed at hits (factor) and how far the direction has turned there (added share): see `hitVelocity`. */
  readonly flow: number;
  readonly turnedBias: number;
  /** Added to the time warp of flowing moves (see `planGap`). */
  readonly warpShift: number;
  /** The scatter of the hits (factor). */
  readonly aimScale: number;
  /** Waiting: added to each kind's log share (in the order of `WAIT_KINDS`). */
  readonly waitBias: readonly number[];
  /** How often it moves while waiting (factor), how far (factor) and how long its moves take (factor of players' median). */
  readonly activity: number;
  /** How much it creeps at rest (factor). */
  readonly drift: number;
  readonly restSize: number;
  readonly moveTime: number;
  /** Share of the restless bursts that loop (small for players who do not circle), and which way (screen y down: true is anticlockwise on screen). */
  readonly circleShare: number;
  readonly circleCcw: boolean;
  /** Share of the longer quiet stretches in which it stops dead (no tremor). */
  readonly liftShare: number;
  /** Real ms between the reports of the pen or mouse (1000, 200 or 133 a second). */
  readonly reportPeriod: number;
}

/** Players' slack behind a slider's ball on average (radii; see `NaturalStyle.slack`). */
export const SLACK_MEAN = 0.85;

/**
 * The correlated habits: their mean and standard deviation across players
 * and the correlations, in this order: slack, carry, warp, flow (log) and
 * scatter (log). The warp shifts the fastest point earlier (by about 0.33
 * of the move per unit), so it correlates as the fastest point does with
 * the sign turned.
 */
const MEAN = [SLACK_MEAN, (4.3 * Math.PI) / 180, 0, 0, 0];
const SPREAD = [0.08, (4.3 * Math.PI) / 180, 0.13, 0.29, 0.09];
const CORRELATION = [
  [1, 0.02, 0.14, 0.51, 0.31],
  [0.02, 1, 0.02, 0.17, 0.09],
  [0.14, 0.02, 1, 0.24, -0.19],
  [0.51, 0.17, 0.24, 1, 0.25],
  [0.31, 0.09, -0.19, 0.25, 1],
];
/** Spread (log) from player to player of each waiting kind's share. */
const WAIT_BIAS_SPREAD = 0.6;
/** Waiting: spread (log) of the activity, of the size and of the pace of the moves. */
const ACTIVITY_SPREAD = 0.5;
const SIZE_SPREAD = 0.35;
const PACE_SPREAD = 0.15;
/** Spread (log) of how much it creeps at rest. */
const DRIFT_SPREAD = 0.4;
/** The share of quiet stretches stopping dead: its largest, and the power of a uniform draw. */
const LIFT_MOST = 0.9;
const LIFT_POWER = 1.5;
/** The share of players who circle, of their restless bursts that loop, and of the others'. */
const CIRCLERS = 0.5;
const LOOP_SHARE = 0.3;
const RARE_LOOP_SHARE = 0.03;

/** The lower triangle `L` with `L L^T = m` (m symmetric positive definite). */
function cholesky(m: readonly (readonly number[])[]): number[][] {
  const n = m.length;
  const l = m.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = m[i]![j]!;
      for (let k = 0; k < j; k++) s -= l[i]![k]! * l[j]![k]!;
      l[i]![j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / l[j]![j]!;
    }
  }
  return l;
}
const FACTOR = cholesky(CORRELATION);

/** The style of `seed` (draws with index -1). */
export function naturalStyle(seed: number): NaturalStyle {
  // gauss(k) draws 2k and 2k + 1: the correlated habits k 0 to 4, the
  // others from k 30 on (draws 20 to 24 are uniform draws).
  const z = MEAN.map((_, k) => gauss(seed, -1, P_STYLE, k));
  const x = MEAN.map((m, i) => m + SPREAD[i]! * FACTOR[i]!.reduce((s, f, k) => s + f * z[k]!, 0));
  const circles = naturalRandom(seed, -1, P_STYLE, 20) < CIRCLERS;
  return {
    slack: Math.max(0.3, x[0]!),
    followAhead: 15,
    followSmooth: 30,
    carry: x[1]!,
    warpShift: x[2]!,
    flow: Math.exp(x[3]!),
    turnedBias: 0.05 * gauss(seed, -1, P_STYLE, 6),
    aimScale: Math.exp(x[4]!),
    waitBias: [30, 31, 32, 33].map((k) => WAIT_BIAS_SPREAD * gauss(seed, -1, P_STYLE, k)),
    activity: Math.exp(ACTIVITY_SPREAD * gauss(seed, -1, P_STYLE, 34)),
    restSize: Math.exp(SIZE_SPREAD * gauss(seed, -1, P_STYLE, 35)),
    moveTime: Math.exp(PACE_SPREAD * gauss(seed, -1, P_STYLE, 36)),
    drift: Math.exp(DRIFT_SPREAD * gauss(seed, -1, P_STYLE, 37)),
    circleShare: circles
      ? LOOP_SHARE * (0.5 + naturalRandom(seed, -1, P_STYLE, 21))
      : RARE_LOOP_SHARE,
    circleCcw: naturalRandom(seed, -1, P_STYLE, 22) < 0.5,
    liftShare: LIFT_MOST * naturalRandom(seed, -1, P_STYLE, 24) ** LIFT_POWER,
    reportPeriod: reportPeriodOf(naturalRandom(seed, -1, P_STYLE, 23)),
  };
}

/**
 * How far (log share) `NaturalTuning.waitActivity` tilts the kinds of wait:
 * restless ones more common by its log times this, still ones less.
 */
const ACTIVITY_TILT = 0.7;

/**
 * `style` with the tuning's factors applied to the habits they scale. The
 * other fields of the tuning scale nothing a seed draws (a measured
 * constant, or a value of their own such as `progressCap`), so the code
 * that uses them reads them from the tuning where it uses them.
 */
export function tunedStyle(style: NaturalStyle, tuning: NaturalTuning): NaturalStyle {
  const tilt = ACTIVITY_TILT * Math.log(tuning.waitActivity);
  // In the order of `WAIT_KINDS`: stay, shift, glide, restless.
  const kindTilt = [-tilt, 0, 0, tilt];
  return {
    ...style,
    slack: style.slack * tuning.followSlack,
    aimScale: style.aimScale * tuning.scatter,
    activity: style.activity * tuning.waitActivity,
    drift: style.drift * tuning.restMotion,
    restSize: style.restSize * tuning.restlessRange,
    waitBias: style.waitBias.map((bias, k) => bias + Math.log(tuning.kindBias[k]!) + kindTilt[k]!),
  };
}

/** The longest time (real ms) between a pen's reports: a 133 Hz tablet. */
export const LONGEST_REPORT_PERIOD = 7.5;

/** A mouse or a fast tablet for some players, a 200 or 133 Hz tablet for most. */
function reportPeriodOf(u: number): number {
  return u < 0.3 ? 1 : u < 0.8 ? 5 : LONGEST_REPORT_PERIOD;
}
