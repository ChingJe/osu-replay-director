/**
 * Keeping a wait inside its allowed area: where a move settles, and the
 * sampled path, checked against the area and made simpler until it holds.
 */

import { type Area, inArea, towardsArea } from '../area.ts';
import { add, dot, len, mul, sub } from '../geometry.ts';
import { type SubMove, subMovePath } from '../submoves.ts';
import type { Vec } from '../types.ts';

/** Real ms between the samples of a wait's path. */
export const STEP = 2;

/** A wait's path sampled every `STEP` real ms, and the moves it was made of. */
export interface SampledWait {
  xs: Float64Array;
  ys: Float64Array;
  count: number;
  moves: readonly SubMove[];
}

/**
 * Where a move from `from` towards `target` ends: as far along as the area
 * allows, then in from its edge by `wanted` px (towards its anchor), or by
 * as much as the area has room for.
 */
export function settleSpot(area: Area, from: Vec, target: Vec, wanted: number): Vec {
  const q = towardsArea(area, from, target);
  // An area too small about its anchor keeps less room.
  const room = Math.min(wanted, 0.5 * Math.max(0, -excess(area, area.anchor)));
  if (inArea(area, q, room) || !inArea(area, area.anchor, room)) return q;
  let lo = 0;
  let hi = 1;
  for (let j = 0; j < 24; j++) {
    const mid = (lo + hi) / 2;
    if (inArea(area, add(q, mul(sub(area.anchor, q), mid)), room)) hi = mid;
    else lo = mid;
  }
  return add(q, mul(sub(area.anchor, q), hi));
}

/**
 * The path of `moves` from `p0` at `v0` sampled every `STEP` real ms for
 * `total` ms, kept in `area`: the first move may start outside it (or
 * carry the cursor on a little), but never further out than it started;
 * after that every sample is inside. Where it is not, the moves are made
 * simpler until it is: no overlaps and bows, less of the speed carried
 * on, the first move only, and last a straight move into the area.
 */
export function checked(
  p0: Vec,
  v0: Vec,
  moves: readonly SubMove[],
  area: Area,
  total: number,
  carryMost: number,
): SampledWait {
  const count = Math.max(1, Math.ceil(total / STEP));
  const outside = Math.max(0, excess(area, p0));
  const plain = (list: readonly SubMove[]): SubMove[] => {
    const out: SubMove[] = [];
    let t = 0;
    for (const m of list) {
      const t0 = Math.max(m.t0, t);
      out.push({ ...m, t0, bend: 0 });
      t = t0 + m.dur;
    }
    return out.filter((m) => m.t0 + m.dur <= total);
  };
  const first = moves[0]!;
  const tries: [Vec, readonly SubMove[]][] = [
    [v0, moves],
    [v0, plain(moves)],
    [mul(v0, 0.5), plain(moves)],
    [mul(v0, 0.25), [first]],
    [[0, 0], [first]],
  ];
  for (const [v, list] of tries) {
    const path = subMovePath(p0, v, list, carryMost);
    const firstEnd = list[0]!.t0 + list[0]!.dur;
    const xs = new Float64Array(count + 1);
    const ys = new Float64Array(count + 1);
    let ok = true;
    let last = outside;
    for (let j = 0; j <= count && ok; j++) {
      const s = Math.min(total, j * STEP);
      const p = path(s);
      xs[j] = p[0];
      ys[j] = p[1];
      // Off the area at first, it only ever gets back towards it.
      const e = excess(area, p);
      if (e > (s <= firstEnd ? Math.max(0, Math.min(outside, last)) : 0) + 1e-6) ok = false;
      last = e;
    }
    if (ok) return { xs, ys, count, moves: list };
  }
  // A straight move into the area from where it is (never further out on the way).
  const list = [{ ...first, bend: 0 }];
  const path = subMovePath(p0, [0, 0], list, carryMost);
  const xs = new Float64Array(count + 1);
  const ys = new Float64Array(count + 1);
  for (let j = 0; j <= count; j++) {
    const p = path(Math.min(total, j * STEP));
    xs[j] = p[0];
    ys[j] = p[1];
  }
  return { xs, ys, count, moves: list };
}

/** How far (px) `p` lies outside `area` (negative inside). */
export function excess(area: Area, p: Vec): number {
  let most = Number.NEGATIVE_INFINITY;
  for (const [n, c] of area.planes) most = Math.max(most, dot(n, p) - c);
  if (area.disc) most = Math.max(most, len(sub(p, area.disc.centre)) - area.disc.radius);
  return most;
}
