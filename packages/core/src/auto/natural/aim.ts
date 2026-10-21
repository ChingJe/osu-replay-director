/**
 * Where the natural cursor presses circles and slider heads: the centre plus
 * a random offset.
 *
 * Measured on top players (radii R): the offset has a standard deviation
 * of 0.25 R per axis (0.21 R where the gap before is 200 ms or more),
 * 1.08 times that along the way in and 0.92 times across; on average it
 * falls 0.03 R short along the way in and lies 0.01 R (straight on) to
 * 0.07 R (turning back) towards the next object. Consecutive offsets
 * correlate by 0.42 when the gap is under 100 ms and by 0.11 otherwise
 * (set a little higher here: the tremor and the press timing add
 * uncorrelated noise).
 */

import { clamp, lerp } from '../../math.ts';
import { add, capLength, len, mul, sub, unit } from './geometry.ts';
import { streamShare } from './flow.ts';
import { P_AIM, gauss2 } from './random.ts';
import { FRAME } from './frame.ts';
import type { Context, Vec } from './types.ts';

/**
 * In streams (see `streamShare`): the offset's standard deviation (radii
 * per axis), its correlation from note to note, and how far (radii) it
 * lies to the inside of a turn of 90 degrees or more (players: 0.15 and
 * 0.21 radii across and along within a stream, median; correlation 0.3
 * from note to note; 0.12 radii to the inside of turns over 20 degrees).
 */
const STREAM_SD = 0.22;
const STREAM_RHO = 0.85;
const STREAM_CUT = 0.25;
/** In streams the offset is stretched along the way in (being early or late shows there) and narrowed across. */
const STREAM_ALONG = 1.3;
const STREAM_ACROSS = 0.85;

/** Largest offset from the centre (radii): circles, and slider heads (the press has to start the tracking). */
const AIM_LIMIT = 0.75;
const HEAD_AIM_LIMIT = 0.6;
/**
 * A slider head's press is also kept within `BALL_REACH` radii of the ball
 * wherever it is until a frame after the press (`BALL_CHECKS` points of the
 * way checked).
 */
const BALL_REACH = 0.85;
const BALL_CHECKS = 8;

/** The furthest (radii) any press is from the centre of its circle or slider head, whatever the scatter. */
export const PRESS_REACH = Math.max(AIM_LIMIT, HEAD_AIM_LIMIT, BALL_REACH);
/**
 * A slider whose ball gets too far for a press within `BALL_REACH` of it
 * everywhere: pressed on the middle (see `pressSpot`) while that is at
 * most `MIDDLE_UNTIL` radii from the farthest place, on the head (within
 * `ON_HEAD` radii) from `HEAD_FROM` radii, and moving from one to the
 * other in between.
 */
const MIDDLE_UNTIL = 0.95;
const HEAD_FROM = 1.25;
const ON_HEAD = 0.15;

/** Per object: where it aims to press (null for spinners), before the tremor and the limits of `pressSpot`. */
export function aimSpots(context: Context): (Vec | null)[] {
  const { run, seed, rate } = context;
  const R = run.radius;
  const objs = run.objects;
  const out: (Vec | null)[] = [];
  let noise: Vec = [0, 0];
  /** The noise starts afresh: at the run's start and after a spinner. */
  let restart = true;
  objs.forEach((ob, k) => {
    if (ob.kind === 'spinner') {
      out.push(null);
      restart = true;
      return;
    }
    const centre: Vec = [ob.x, ob.y];
    const before = objs[k - 1];
    const from: Vec | null =
      before && before.kind !== 'spinner'
        ? [before.ex, before.ey]
        : k === 0 && run.start
          ? run.start.p
          : null;
    const first = restart;
    const gapReal = first ? Number.POSITIVE_INFINITY : (ob.t - before!.end) / rate;
    const stream = from ? streamShare(gapReal, len(sub(centre, from)) / R) : 0;
    const rho = lerp(0.15, STREAM_RHO, stream);
    const g = gauss2(seed, ob.index, P_AIM);
    const fresh = Math.sqrt(1 - rho * rho);
    noise = first ? g : [rho * noise[0] + fresh * g[0], rho * noise[1] + fresh * g[1]];
    restart = false;
    // The player's own scatter (see `NaturalStyle.aimScale`).
    const sd =
      lerp(
        lerp(0.25, 0.21, clamp((gapReal - 150) / 100, 0, 1)),
        STREAM_SD * context.tuning.streamScatter,
        stream,
      ) *
      R *
      context.style.aimScale;
    const way = from ? unit(sub(centre, from)) : ([0, 0] as Vec);
    let offset: Vec;
    if (len(way) > 0) {
      // The (world) noise stretched along the way in.
      const stretch = lerp(1.08, STREAM_ALONG, stream);
      const along = (noise[0] * way[0] + noise[1] * way[1]) * sd * stretch - 0.03 * R;
      const across =
        (-noise[0] * way[1] + noise[1] * way[0]) * sd * lerp(0.92, STREAM_ACROSS, stream);
      offset = [way[0] * along - way[1] * across, way[1] * along + way[0] * across];
    } else {
      offset = [noise[0] * sd, noise[1] * sd];
    }
    const next = objs[k + 1];
    if (next && next.kind !== 'spinner') {
      const out2 = unit(sub([next.x, next.y], centre));
      const turn = len(way) > 0 ? Math.acos(clamp(way[0] * out2[0] + way[1] * out2[1], -1, 1)) : 0;
      const shift = (0.01 + 0.06 * clamp(turn / (Math.PI * (150 / 180)), 0, 1)) * R;
      offset = add(offset, mul(out2, shift * (1 - stream)));
      // In a stream, towards the inside of the turn (the curve cuts the corner).
      const inside = from ? sub(mul(add(from, [next.x, next.y]), 0.5), centre) : ([0, 0] as Vec);
      if (len(inside) > 1) {
        const cut = STREAM_CUT * clamp(turn / (Math.PI / 2), 0, 1) * stream * R;
        offset = add(offset, mul(unit(inside), cut));
      }
    }
    out.push(add(centre, offset));
  });
  return out;
}

/**
 * Where object `k` is pressed at `press` when aiming at `spot` (the tremor
 * included): within `AIM_LIMIT` radii of a circle's centre; on a slider
 * head within `HEAD_AIM_LIMIT` radii, and within `BALL_REACH` radii of the
 * ball (every place the game may take it to be) until a frame after the
 * press. On a very short slider (a kick or buzz slider) the ball is already
 * away from the head, and its ticks, repeats and end are checked before the
 * tracking can start: the press then moves towards the middle of the head
 * and the ball's farthest point from it (so up to `BALL_REACH` radii from
 * the head), as far as needed. A ball that gets too far for that is
 * pressed on that middle (no further than `BALL_REACH` radii from the
 * head) while it stays nearly within a radius of every place the ball
 * gets, and further on, nearer and nearer the head (where the follow takes
 * the cursor along with the ball).
 */
export function pressSpot(context: Context, k: number, spot: Vec, press: number): Vec {
  const { run, rate } = context;
  const R = run.radius;
  const ob = run.objects[k]!;
  const centre: Vec = [ob.x, ob.y];
  if (ob.kind !== 'slider') return add(centre, capLength(sub(spot, centre), AIM_LIMIT * R));
  const p = add(centre, capLength(sub(spot, centre), HEAD_AIM_LIMIT * R));
  const until = Math.min(ob.end, Math.max(press, ob.t) + FRAME * rate);
  const times: number[] = [];
  for (let j = 0; j <= BALL_CHECKS; j++) times.push(ob.t + ((until - ob.t) * j) / BALL_CHECKS);
  const balls = times.flatMap((t) => run.checkedBallsAt(k, t));
  const most = BALL_REACH * R;
  const farthest = (q: Vec): number => Math.max(...balls.map((b) => len(sub(b, q))));
  if (farthest(p) <= most) return p;
  const far = balls.reduce((a, b) => (len(sub(b, centre)) > len(sub(a, centre)) ? b : a));
  const middle = mul(add(centre, far), 0.5);
  const atMiddle = farthest(middle);
  if (atMiddle > most) {
    // Too far for any spot on the way: on the middle up to `MIDDLE_UNTIL`
    // radii from the farthest point, then moving onto the head by
    // `HEAD_FROM` radii.
    const w = clamp((atMiddle - MIDDLE_UNTIL * R) / ((HEAD_FROM - MIDDLE_UNTIL) * R), 0, 1);
    // Never further from the head than `BALL_REACH` radii (the middle is
    // that near while the farthest place is that near to it).
    const near = add(centre, capLength(sub(middle, centre), most));
    const onHead = add(centre, capLength(sub(spot, centre), ON_HEAD * R));
    return add(near, mul(sub(onHead, near), w));
  }
  // The least `share` of the way to the middle within reach of every point.
  let lo = 0;
  let hi = 1;
  for (let j = 0; j < 20; j++) {
    const share = (lo + hi) / 2;
    if (farthest(add(p, mul(sub(middle, p), share))) <= most) hi = share;
    else lo = share;
  }
  return add(p, mul(sub(middle, p), hi));
}
