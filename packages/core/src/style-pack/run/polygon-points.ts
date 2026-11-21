/**
 * The points of a polygon built from a list: the cut at `untilX` and the plain helpers the frame
 * uses to collect points (flat `[x0, y0, x1, y1, …]`).
 */

/** Adds a point; false (and nothing added) when either coordinate is not a number. */
export function pushPoint(into: number[], x: unknown, y: unknown): boolean {
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  into.push(x, y);
  return true;
}

/**
 * Keeps the points with x <= `until`. At the first point beyond it, when some point was kept, the
 * point where the line from the last kept point to it crosses x = `until` is added, and the rest
 * is dropped; when the last kept point is itself at `until` the line already ends there and no
 * point is added (a segment of no length would spoil the end of a stroke). Points are taken to be
 * in order left to right; when the first point is already beyond `until` nothing is kept.
 */
export function cutAfter(points: number[], until: number): void {
  for (let at = 0; at < points.length; at += 2) {
    const x = points[at]!;
    if (!(x > until)) continue;
    const y = points[at + 1]!;
    points.length = at;
    if (at > 0 && points[at - 2]! < until) {
      const beforeX = points[at - 2]!;
      const beforeY = points[at - 1]!;
      const t = (until - beforeX) / (x - beforeX);
      points.push(until, beforeY + (y - beforeY) * t);
    }
    return;
  }
}

/**
 * The part of an open polyline between two shares of its length: `start` and `end` are 0 to 1 of
 * the total length of the line (as After Effects' Trim Paths and SVG's `pathLength` take them),
 * and are held to that range. The cut points are found on their segments, and the points of the
 * line between them are kept as they are.
 *
 * - From 0 to 1 (or beyond) the line is returned as it is, repeated points and all.
 * - `start` at or after `end`: nothing is left, so null.
 * - A line with no length (one point, or the same point repeated) has nothing to cut and is
 *   returned as it is.
 */
export function trimPoints(points: readonly number[], start: number, end: number): number[] | null {
  const from = Math.min(1, Math.max(0, start));
  const to = Math.min(1, Math.max(0, end));
  if (!(from < to)) return null;
  if (from === 0 && to === 1) return [...points];
  const count = points.length / 2;
  // `reach[i]` is how far along the line the i-th point is.
  const reach: number[] = [0];
  for (let at = 1; at < count; at++) {
    reach.push(
      reach[at - 1]! +
        Math.hypot(
          points[2 * at]! - points[2 * at - 2]!,
          points[2 * at + 1]! - points[2 * at - 1]!,
        ),
    );
  }
  const total = reach[count - 1]!;
  if (!(total > 0)) return [...points];
  const startAt = from * total;
  const endAt = to * total;
  const result: number[] = [];
  pushAlong(result, points, reach, startAt);
  for (let at = 0; at < count; at++) {
    if (reach[at]! > startAt && reach[at]! < endAt)
      result.push(points[2 * at]!, points[2 * at + 1]!);
  }
  pushAlong(result, points, reach, endAt);
  return result;
}

/** Adds the point `distance` along the line whose points are `points` (`reach` as in {@link trimPoints}). */
function pushAlong(
  into: number[],
  points: readonly number[],
  reach: readonly number[],
  distance: number,
): void {
  const last = reach.length - 1;
  let segment = 0;
  // The segment the distance ends in: the first that reaches it, skipping those with no length.
  while (
    segment < last - 1 &&
    !(reach[segment + 1]! >= distance && reach[segment + 1]! > reach[segment]!)
  ) {
    segment++;
  }
  const span = reach[segment + 1]! - reach[segment]!;
  const t = span > 0 ? Math.min(1, Math.max(0, (distance - reach[segment]!) / span)) : 0;
  const x0 = points[2 * segment]!;
  const y0 = points[2 * segment + 1]!;
  into.push(x0 + (points[2 * segment + 2]! - x0) * t, y0 + (points[2 * segment + 3]! - y0) * t);
}
