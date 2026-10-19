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
import { P_AIM, gauss2 } from './random.ts';
import type { Context, Vec } from './types.ts';

/** Largest offset from the centre (radii): circles, and slider heads (the press has to start the tracking). */
export const AIM_LIMIT = 0.75;
export const HEAD_AIM_LIMIT = 0.6;

/** Per object: where it is pressed (null for spinners), before the tremor. */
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
    const rho = lerp(0.45, 0.15, clamp((gapReal - 90) / 20, 0, 1));
    const g = gauss2(seed, ob.index, P_AIM);
    const fresh = Math.sqrt(1 - rho * rho);
    noise = first ? g : [rho * noise[0] + fresh * g[0], rho * noise[1] + fresh * g[1]];
    restart = false;
    const sd = lerp(0.25, 0.21, clamp((gapReal - 150) / 100, 0, 1)) * R;
    const way = from ? unit(sub(centre, from)) : ([0, 0] as Vec);
    let offset: Vec;
    if (len(way) > 0) {
      // The (world) noise stretched along the way in.
      const along = (noise[0] * way[0] + noise[1] * way[1]) * sd * 1.08 - 0.03 * R;
      const across = (-noise[0] * way[1] + noise[1] * way[0]) * sd * 0.92;
      offset = [way[0] * along - way[1] * across, way[1] * along + way[0] * across];
    } else {
      offset = [noise[0] * sd, noise[1] * sd];
    }
    const next = objs[k + 1];
    if (next && next.kind !== 'spinner') {
      const out2 = unit(sub([next.x, next.y], centre));
      const turn = len(way) > 0 ? Math.acos(clamp(way[0] * out2[0] + way[1] * out2[1], -1, 1)) : 0;
      const shift = (0.01 + 0.06 * clamp(turn / (Math.PI * (150 / 180)), 0, 1)) * R;
      offset = add(offset, mul(out2, shift));
    }
    const limit = (ob.kind === 'slider' ? HEAD_AIM_LIMIT : AIM_LIMIT) * R;
    out.push(add(centre, capLength(offset, limit)));
  });
  return out;
}
