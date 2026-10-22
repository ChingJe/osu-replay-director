/** The slow creep of a hand at rest, added to a wait's sampled path. */

import { clamp } from '../../../math.ts';
import { type Area, towardsArea } from '../area.ts';
import { add, dot, len, mul, sub } from '../geometry.ts';
import type { Vec } from '../types.ts';
import type { Draws } from './draws.ts';
import { STEP, type SampledWait, excess } from './settle.ts';

/**
 * The creep at rest (see `addCreep`): its size (px, standard deviation per
 * axis, by the player's `drift`), the real ms between its knots and over
 * which it fades in after the first move (players creep at about 0.065
 * px/ms, median, a fifth of the time).
 */
export const CREEP = 15;
const CREEP_KNOT = 150;
const CREEP_FADE = 200;
/** Real ms over which the creep slows into a stop and picks up after it. */
const CREEP_EASE = 80;
/** How much (px) the creep's room rounds the area's corners (see `smoothExcess`). */
const ROUNDING = 4;

/**
 * The slow creep of a hand at rest, added to the sampled path: a smooth
 * wander (a cubic B-spline through knots `CREEP_KNOT` ms apart, `size` px
 * from where the path is, standard deviation per axis) that pauses where
 * the cursor stops dead (`lifted`) and fades in after the first move. Kept
 * in the area: never further than the edge, shrinking softly towards it.
 */
export function addCreep(
  r: Draws,
  sampled: SampledWait,
  area: Area,
  lifted: readonly (readonly [number, number])[],
  size: number,
): void {
  const { xs, ys, count, moves } = sampled;
  const first = moves[0]!;
  const firstEnd = first.t0 + first.dur;
  // Time that runs only outside the stops, slowing smoothly into each and
  // speeding up out of it (on the sample grid).
  const rateAt = (s: number): number => {
    let rate = 1;
    for (const [a, b] of lifted) {
      if (s >= a && s <= b) return 0;
      const away = s < a ? (a - s) / CREEP_EASE : (s - b) / CREEP_EASE;
      const u = Math.min(1, away);
      rate = Math.min(rate, u * u * (3 - 2 * u));
    }
    return rate;
  };
  const clock = new Float64Array(count + 1);
  for (let j = 1; j <= count; j++) clock[j] = clock[j - 1]! + STEP * rateAt((j - 0.5) * STEP);
  const creepTime = (s: number): number =>
    clock[Math.min(count, Math.max(0, Math.round(s / STEP)))]!;
  const knots = Math.ceil(creepTime(count * STEP) / CREEP_KNOT) + 4;
  const fadeFrom = creepTime(firstEnd);
  const ox: number[] = [0, 0];
  const oy: number[] = [0, 0];
  for (let k = 2; k < knots; k++) {
    ox.push(size * r.normal());
    oy.push(size * r.normal());
  }
  const spline = (o: readonly number[], u: number): number => {
    const k = Math.floor(u);
    const f = u - k;
    const at = (j: number): number => o[Math.min(o.length - 1, Math.max(0, j))]!;
    const b0 = (1 - f) ** 3 / 6;
    const b1 = (3 * f ** 3 - 6 * f ** 2 + 4) / 6;
    const b2 = (-3 * f ** 3 + 3 * f ** 2 + 3 * f + 1) / 6;
    const b3 = f ** 3 / 6;
    return b0 * at(k - 1) + b1 * at(k) + b2 * at(k + 1) + b3 * at(k + 2);
  };
  for (let j = 0; j <= count; j++) {
    const s = j * STEP;
    const t = creepTime(s);
    const fade = clamp((t - fadeFrom) / CREEP_FADE, 0, 1);
    const p: Vec = [xs[j]!, ys[j]!];
    const w = fade * fade * (3 - 2 * fade);
    if (w <= 0) continue;
    const u = t / CREEP_KNOT + 1;
    const o = mul([spline(ox, u), spline(oy, u)], w);
    // Never past the edge, and softly (a hard stop there would jerk): at
    // most the distance to the edge, shrinking the more it would go.
    const reach = Math.max(0, -smoothExcess(area, p) - 1);
    const away = len(o);
    const kept = away > 1e-9 && reach > 0 ? (reach * Math.tanh(away / reach)) / away : 0;
    const q = towardsArea(area, p, add(p, mul(o, kept)));
    xs[j] = q[0];
    ys[j] = q[1];
  }
}

/**
 * `excess` with the corners rounded (a smooth maximum over the edges, never
 * below the plain one): the creep's room changes smoothly where the
 * nearest edge changes.
 */
function smoothExcess(area: Area, p: Vec): number {
  const most = excess(area, p);
  let sum = 0;
  for (const [n, c] of area.planes) sum += Math.exp((dot(n, p) - c - most) / ROUNDING);
  if (area.disc) {
    sum += Math.exp((len(sub(p, area.disc.centre)) - area.disc.radius - most) / ROUNDING);
  }
  return most + ROUNDING * Math.log(sum);
}
