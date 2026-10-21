/**
 * Where the natural cursor may be while it waits: a convex area made of
 * half-planes and at most one disc.
 *
 * - Clear of the playfield's edges by `EDGE_MARGIN` px (players' cursors
 *   do run off the playfield now and then, but a cursor that meets an edge
 *   and stops or turns there reads as a bot).
 * - For an object far from where the cursor was left: no more than a cap
 *   of the way towards it (see `gaps.ts`), so the cursor never seems to
 *   know exactly where an object it cannot see yet is; and, for one only
 *   a few radii off, not much further from it than the cursor was.
 * - For an object near where the cursor was left: never further from it
 *   than the cursor was (a disc around it), and as far off the playfield
 *   as the object itself is.
 */

import { clamp } from '../../math.ts';
import { add, dot, len, mul, sub } from './geometry.ts';
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from './playfield.ts';
import type { Vec } from './types.ts';

/** How far (px) the waiting cursor keeps from the playfield's edges. */
export const EDGE_MARGIN = 10;

/** A convex area: `n · p <= c` for every half-plane, and within the disc. */
export interface Area {
  readonly planes: readonly (readonly [n: Vec, c: number])[];
  readonly disc: { readonly centre: Vec; readonly radius: number } | null;
  /** A point well inside it. */
  readonly anchor: Vec;
}

/** Whether `p` lies in `area` (with `slack` px to spare on every side). */
export function inArea(area: Area, p: Vec, slack = 0): boolean {
  for (const [n, c] of area.planes) if (dot(n, p) > c - slack) return false;
  const disc = area.disc;
  return !disc || len(sub(p, disc.centre)) <= disc.radius - slack;
}

/** The point furthest along the way from `from` (inside the area) to `p` that is still inside it. */
export function towardsArea(area: Area, from: Vec, p: Vec, slack = 0): Vec {
  if (inArea(area, p, slack)) return p;
  let lo = 0;
  let hi = 1;
  for (let j = 0; j < 24; j++) {
    const mid = (lo + hi) / 2;
    if (inArea(area, add(from, mul(sub(p, from), mid)), slack)) lo = mid;
    else hi = mid;
  }
  return add(from, mul(sub(p, from), lo));
}

/** The playfield's half-planes, `margin` px inside its edges, widened to take in `include` when given. */
function boxPlanes(margin: number, include: Vec | null): [Vec, number][] {
  const x0 = include ? Math.min(margin, include[0]) : margin;
  const x1 = include ? Math.max(PLAYFIELD_WIDTH - margin, include[0]) : PLAYFIELD_WIDTH - margin;
  const y0 = include ? Math.min(margin, include[1]) : margin;
  const y1 = include ? Math.max(PLAYFIELD_HEIGHT - margin, include[1]) : PLAYFIELD_HEIGHT - margin;
  return [
    [[-1, 0], -x0],
    [[1, 0], x1],
    [[0, -1], -y0],
    [[0, 1], y1],
  ];
}

/** `p` pulled `margin` px inside the playfield's edges. */
export function insidePlayfield(p: Vec, margin = EDGE_MARGIN): Vec {
  return [
    clamp(p[0], margin, PLAYFIELD_WIDTH - margin),
    clamp(p[1], margin, PLAYFIELD_HEIGHT - margin),
  ];
}

/**
 * The area for waiting before an object at `centre` that is far from
 * `origin` (where the cursor was left, pulled onto the playfield): at most
 * `cap` of the way towards it, measured along the line between them, and
 * no further from it than `reach` (kept wide enough to take in the
 * anchor; `Infinity` for no such bound).
 */
export function farArea(origin: Vec, centre: Vec, cap: number, reach: number): Area {
  const way = sub(centre, origin);
  const distance = len(way);
  const n: Vec = distance > 0 ? mul(way, 1 / distance) : [1, 0];
  const most = dot(n, origin) + cap * distance;
  let anchor = insidePlayfield(origin);
  // Back from the cap's line when pulling inside took it past (an origin at an edge).
  const over = dot(n, anchor) - (most - 1);
  if (over > 0) anchor = insidePlayfield(sub(anchor, mul(n, over)));
  const radius = Math.max(reach, len(sub(anchor, centre)) + 1);
  return {
    planes: [...boxPlanes(EDGE_MARGIN, null), [n, most]],
    disc: radius < Infinity ? { centre, radius } : null,
    anchor,
  };
}

/**
 * The area for waiting by an object at `centre` that is near: no further
 * from it than `reach`, and inside the playfield or as far off it as the
 * object is.
 */
export function nearArea(centre: Vec, reach: number): Area {
  return {
    planes: boxPlanes(EDGE_MARGIN, centre),
    disc: { centre, radius: reach },
    anchor: centre,
  };
}

/** The area with nothing to come: the playfield inside its margin. */
export function openArea(): Area {
  return {
    planes: boxPlanes(EDGE_MARGIN, null),
    disc: null,
    anchor: [PLAYFIELD_WIDTH / 2, PLAYFIELD_HEIGHT / 2],
  };
}
