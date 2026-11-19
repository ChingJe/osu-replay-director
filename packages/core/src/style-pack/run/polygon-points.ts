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
 * is dropped. Points are taken to be in order left to right; when the first point is already
 * beyond `until` nothing is kept.
 */
export function cutAfter(points: number[], until: number): void {
  for (let at = 0; at < points.length; at += 2) {
    const x = points[at]!;
    if (!(x > until)) continue;
    const y = points[at + 1]!;
    points.length = at;
    if (at > 0) {
      const beforeX = points[at - 2]!;
      const beforeY = points[at - 1]!;
      const t = (until - beforeX) / (x - beforeX);
      points.push(until, beforeY + (y - beforeY) * t);
    }
    return;
  }
}
