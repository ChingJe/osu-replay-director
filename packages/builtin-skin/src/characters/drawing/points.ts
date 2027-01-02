/** Points, smooth curves through them and the random numbers that make a drawn line uneven. */

export type Point = readonly [x: number, y: number];
/** A point a curve goes through; at a corner it turns at once. */
export type Knot = Point | readonly [x: number, y: number, turn: 'corner'];

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const between = (a: Point, b: Point, t: number): Point => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
];

export const smoothstep = (t: number): number => t * t * (3 - 2 * t);

export const corner = (x: number, y: number): Knot => [x, y, 'corner'];

/** A run of numbers from 0 to 1 (1 excluded), the same for the same seed (mulberry32). */
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The point at `t` (0 to 1) from `b` to `c` of the centripetal Catmull-Rom curve `a b c d`. */
function onSpan(a: Point, b: Point, c: Point, d: Point, t: number): Point {
  const gap = (p: Point, q: Point): number =>
    Math.max(1e-3, Math.sqrt(Math.hypot(p[0] - q[0], p[1] - q[1])));
  const t1 = gap(a, b);
  const t2 = t1 + gap(b, c);
  const t3 = t2 + gap(c, d);
  const at = lerp(t1, t2, t);
  const along = (p: Point, q: Point, from: number, to: number): Point =>
    between(p, q, (at - from) / (to - from));
  const [ab, bc, cd] = [along(a, b, 0, t1), along(b, c, t1, t2), along(c, d, t2, t3)];
  return along(along(ab, bc, 0, t2), along(bc, cd, t1, t3), t1, t2);
}

function span(knots: readonly Point[], closed: boolean, step: number): Point[] {
  const count = knots.length;
  const beyond = (end: Point, next: Point): Point => [2 * end[0] - next[0], 2 * end[1] - next[1]];
  const at = (i: number): Point => {
    if (closed) return knots[(i + count) % count]!;
    if (i < 0) return beyond(knots[0]!, knots[1]!);
    if (i >= count) return beyond(knots[count - 1]!, knots[count - 2]!);
    return knots[i]!;
  };
  const found: Point[] = [];
  for (let i = 0; i < (closed ? count : count - 1); i++) {
    const [b, c] = [at(i), at(i + 1)];
    const parts = Math.max(9, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let j = 0; j < parts; j++) found.push(onSpan(at(i - 1), b, c, at(i + 2), j / parts));
  }
  if (!closed) found.push([knots[count - 1]![0], knots[count - 1]![1]]);
  return found;
}

/** The smooth curve through `knots`, as points about `step` apart (and at least 9 between two). */
export function curve(knots: readonly Knot[], step = 10): Point[] {
  const pieces: Knot[][] = [[knots[0]!]];
  knots.forEach((knot, i) => {
    if (i === 0) return;
    pieces.at(-1)!.push(knot);
    if (knot[2] !== undefined && i < knots.length - 1) pieces.push([knot]);
  });
  const drawn = pieces.map((piece) => span(piece as unknown as Point[], false, step));
  return drawn.flatMap((points, i) => (i < drawn.length - 1 ? points.slice(0, -1) : points));
}

/** The smooth closed curve through `knots`. */
export function loop(knots: readonly Knot[], step = 10): Point[] {
  const first = knots.findIndex((knot) => knot[2] !== undefined);
  if (first < 0) return span(knots as readonly Point[], true, step);
  return curve([...knots.slice(first), ...knots.slice(0, first), knots[first]!], step);
}

/** An ellipse with fuller corners; `power` 2 is the ellipse itself. */
export function squircle(centre: Point, radii: Point, power: number, flatBelow = 0): Point[] {
  const full = (x: number): number => Math.sign(x) * Math.abs(x) ** (2 / power);
  return Array.from({ length: 72 }, (_, i): Point => {
    const angle = (i / 72) * 2 * Math.PI;
    const [across, down] = [Math.cos(angle), Math.sin(angle)];
    const narrowed = down > 0 ? 1 - flatBelow * down : 1;
    return [centre[0] + full(across) * radii[0] * narrowed, centre[1] + full(down) * radii[1]];
  });
}

/**
 * Places on a ball seen from a little above its middle: `longitude` from its front and `fromTop`
 * from its top, in degrees.
 */
export function onBall(
  centre: Point,
  radius: number,
  tilt: number,
): (longitude: number, fromTop: number) => Point {
  const DEGREE = Math.PI / 180;
  /** Past this hair no longer lies on the head but hangs. */
  const HANGS = 96;
  return (longitude, fromTop) => {
    const down = Math.min(fromTop, HANGS) * DEGREE;
    const x = Math.sin(down) * Math.sin(longitude * DEGREE);
    const y =
      Math.cos(down) * Math.cos(tilt * DEGREE) -
      Math.sin(down) * Math.cos(longitude * DEGREE) * Math.sin(tilt * DEGREE);
    return [centre[0] + x * radius, centre[1] - y * radius + Math.max(0, fromTop - HANGS) * 5.6];
  };
}
