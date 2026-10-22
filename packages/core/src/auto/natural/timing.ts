/**
 * When the natural cursor presses each object: on time plus a human timing
 * error, always within three quarters of the 300 window.
 *
 * Measured on top players (real time): after the mean of each play is taken
 * off, the errors have a standard deviation of about 8 ms (11 ms where the
 * gap before the object is 200 ms or more, a little more on slider heads),
 * consecutive errors correlate (r = 0.43), and each play has its own mean
 * (standard deviation about 3 ms).
 */

import { clamp, lerp } from '../../math.ts';
import { P_TIMING, gauss } from './random.ts';
import type { Context, Vec } from './types.ts';

/** Correlation of consecutive errors. */
const PHI = 0.43;
/** Terms of the correlated sum (PHI^16 is below 1e-5). */
const TERMS = 16;
/** Error standard deviation (real ms) for short and long gaps before the object. */
const SIGMA_SHORT = 8;
const SIGMA_LONG = 11;
const SLIDER_HEAD_FACTOR = 1.15;
/** Standard deviation of a play's mean error (real ms). */
const PLAY_MEAN_SIGMA = 3;
/** The standard deviation is kept within this fraction of the 300 window (tight windows: OD 10 and DT). */
const SIGMA_OF_WINDOW = 0.4;
/** Errors are clamped to this fraction of the 300 window. */
const WINDOW_SHARE = 0.75;
/** A slider head pressed late leaves the ball at most this many radii away from the head. */
const LATE_HEAD_RADII = 0.25;

/**
 * The correlated part of the error of the object with beatmap index
 * `index`: a moving sum over the indices before it, so that it depends on
 * the index alone (a part of a map computed alone matches the whole map).
 */
function correlated(seed: number, index: number): number {
  let sum = 0;
  let weight = 1;
  for (let j = 0; j < TERMS; j++) {
    sum += weight * gauss(seed, index - j, P_TIMING);
    weight *= PHI;
  }
  return sum * Math.sqrt(1 - PHI * PHI);
}

/**
 * Press time of every object of the run (beatmap ms). Spinners are pressed
 * on time. Presses keep their order (and stay after a slider or spinner
 * before them has ended, which would otherwise lock the object), a slider
 * head is not pressed after its first scoring point or once the ball has
 * moved off, and nothing is pressed after the next object's time.
 */
export function pressTimes(context: Context): number[] {
  const { run, seed, rate } = context;
  const objs = run.objects;
  const w = run.window300;
  const limit = WINDOW_SHARE * w;
  const sigmaCap = (SIGMA_OF_WINDOW * w) / rate;
  // The play's own mean error: one number per seed.
  const playMean = PLAY_MEAN_SIGMA * gauss(seed, -1, P_TIMING, 1);
  const out: number[] = [];
  let previousEnd = run.start ? run.start.t : Number.NEGATIVE_INFINITY;
  let previousPress = run.start ? run.start.t : Number.NEGATIVE_INFINITY;
  let previousLong = false;
  objs.forEach((ob, k) => {
    if (ob.kind === 'spinner') {
      out.push(ob.t);
      previousPress = ob.t;
      previousEnd = ob.end;
      previousLong = true;
      return;
    }
    const gapReal = (ob.t - previousEnd) / rate;
    let sigma = lerp(SIGMA_SHORT, SIGMA_LONG, clamp((gapReal - 150) / 100, 0, 1));
    if (ob.kind === 'slider') sigma *= SLIDER_HEAD_FACTOR;
    const scale = Math.min(1, sigmaCap / sigma);
    const real = scale * (playMean + sigma * correlated(seed, ob.index));
    const error = clamp(real * rate, -limit, limit);
    let lower = ob.t - limit;
    // Keep the order, and press after a slider or spinner before has ended.
    lower = Math.max(lower, previousPress + Math.min(4, (ob.t - previousPress) / 2));
    if (previousLong) lower = Math.max(lower, Math.ceil(previousEnd) + 1);
    let upper = ob.t + limit;
    if (ob.kind === 'slider') upper = Math.min(upper, lateHeadLimit(context, k));
    // Before the next object's time (a spinner is pressed right then).
    const nextTime = objs[k + 1]?.t ?? run.next?.t;
    if (nextTime !== undefined) upper = Math.min(upper, nextTime - 2);
    // A slider's head counts only when it is hit before stable's end of the
    // slider (one ms before its end rounded up). A slider too short for a
    // press before that is pressed right on time, as the game's own Auto
    // does: its points are due then, and Auto leaves no frame between that
    // end and the press (see `clearBeforeLateHeads` in frame-fixups.ts).
    let onTime = false;
    if (ob.kind === 'slider') {
      const endLimit = Math.ceil(ob.end) - 2;
      if (endLimit < ob.t) onTime = true;
      else upper = Math.min(upper, endLimit);
    }
    const time =
      onTime || lower > upper ? ob.t : clamp(ob.t + error, lower, Math.max(lower, upper));
    out.push(time);
    previousPress = time;
    previousEnd = ob.kind === 'slider' ? ob.end : time;
    previousLong = ob.kind === 'slider';
  });
  return out;
}

/**
 * The latest time a slider head may be pressed: before its first scoring
 * point, and before the ball has moved `LATE_HEAD_RADII` radii from the head
 * (the press has to start the tracking, which needs the cursor within a
 * radius of the ball).
 */
function lateHeadLimit(context: Context, k: number): number {
  const { run } = context;
  const ob = run.objects[k]!;
  let limit = ob.t + run.window300;
  const first = ob.checks[0];
  if (first !== undefined) limit = Math.min(limit, first - 2);
  const head: Vec = [ob.x, ob.y];
  for (let t = ob.t + 1; t <= limit; t += 1) {
    const b = run.ballAt(k, t);
    if (Math.hypot(b[0] - head[0], b[1] - head[1]) > LATE_HEAD_RADII * run.radius) {
      return Math.max(ob.t, t - 1);
    }
  }
  return Math.max(ob.t, limit);
}
