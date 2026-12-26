/**
 * The drawing space of the built-in characters: a desk in mm seen in one slanted parallel
 * projection, drawn in units of a picture 2000 wide in which a head is about 650 wide.
 */

export type Point = readonly [number, number];

const DEG = Math.PI / 180;

/** The slant of everything across the desk, degrees. */
export const EDGE_TURN = 12;
const AXES = {
  x: [Math.cos(EDGE_TURN * DEG), Math.sin(EDGE_TURN * DEG)],
  t: [-Math.cos(43 * DEG) * 0.82, Math.sin(43 * DEG) * 0.82],
  h: [0, -0.8],
} as const;

/** Pixels per millimetre, and where the point `x = FROM`, `t = 0` of the desk's back edge lands. */
const SCALE = 3.2;
const FROM = 124;
const AT: Point = [1000, 1056];

/** Where the point of the desk `x` mm across, `t` mm forward and `h` mm up is drawn. */
export function project(x: number, t: number, h = 0): Point {
  const dx = x - FROM;
  return [
    AT[0] + (dx * AXES.x[0] + t * AXES.t[0] + h * AXES.h[0]) * SCALE,
    AT[1] + (dx * AXES.x[1] + t * AXES.t[1] + h * AXES.h[1]) * SCALE,
  ];
}

/**
 * The frame of the desk's back edge: across it from the point `EDGE_AT`, and straight away from it,
 * negative above the desk. It is the drawing turned by `EDGE_TURN` degrees about that point.
 */
export const EDGE_AT = AT;
export const [EDGE_X, EDGE_Y] = AXES.x;
export function onEdge([x, y]: Point): Point {
  const dx = x - AT[0];
  const dy = y - AT[1];
  return [dx * EDGE_X + dy * EDGE_Y, dy * EDGE_X - dx * EDGE_Y];
}

/** A rounded rectangle lying on the desk, in mm: across `x0`–`x1`, forward `t0`–`t1`, corners `r`. */
export interface DeskRect {
  readonly x0: number;
  readonly x1: number;
  readonly t0: number;
  readonly t1: number;
  readonly r: number;
}

/** The desk, the tablet, its active area, the part the pen covers and the two keys, in mm. */
export const DESK: DeskRect & { readonly bottom: number } = {
  x0: -19,
  x1: 273,
  t0: 0,
  t1: 162,
  r: 8,
  bottom: -12,
};
export const TABLET: DeskRect & { readonly top: number } = {
  x0: 26,
  x1: 176,
  t0: 32,
  t1: 146,
  r: 8,
  top: 6,
};
export const AREA: DeskRect = { x0: 49, x1: 170, t0: 40, t1: 138, r: 3 };
/** Where the pen moves: 80 by 60 mm (the playfield's 4:3) in the middle of the active area. */
export const PEN_SPAN: DeskRect = { x0: 69.5, x1: 149.5, t0: 59, t1: 119, r: 0 };
/** The first key is at the character's left hand, which faces us: the right one of the picture. */
export const KEYS: readonly [DeskRect, DeskRect] = [
  { x0: 217, x1: 250, t0: 64, t1: 102, r: 7 },
  { x0: 181, x1: 214, t0: 64, t1: 102, r: 7 },
];
/** The height of a key's top, up and pressed, mm. */
export const KEY_UP = 11;
export const KEY_DOWN = 3;

/** The outline of `rect` at height `h`, shrunk by `inset` mm on every side: nine points a corner. */
export function deskOutline(rect: DeskRect, h: number, inset = 0): Point[] {
  const r = Math.max(0.3, rect.r - inset);
  const x0 = rect.x0 + inset;
  const x1 = rect.x1 - inset;
  const t0 = rect.t0 + inset;
  const t1 = rect.t1 - inset;
  const corners: readonly [number, number, number][] = [
    [x1 - r, t0 + r, -90],
    [x1 - r, t1 - r, 0],
    [x0 + r, t1 - r, 90],
    [x0 + r, t0 + r, 180],
  ];
  const points: Point[] = [];
  for (const [cx, ct, from] of corners) {
    for (let i = 0; i <= 8; i++) {
      const angle = (from + (i * 90) / 8) * DEG;
      points.push(project(cx + r * Math.cos(angle), ct + r * Math.sin(angle), h));
    }
  }
  return points;
}

function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: readonly Point[]) => {
    const kept: Point[] = [];
    for (const p of list) {
      while (kept.length > 1 && cross(kept.at(-2)!, kept.at(-1)!, p) <= 0) kept.pop();
      kept.push(p);
    }
    kept.pop();
    return kept;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

export function slab(rect: DeskRect, bottom: number, top: number): { side: Point[]; top: Point[] } {
  const upper = deskOutline(rect, top);
  return { side: hull([...deskOutline(rect, bottom), ...upper]), top: upper };
}

export function smooth(
  points: readonly Point[],
  perSpan: number,
  { closed = false, corners = [] as readonly number[] } = {},
): Point[] {
  if (closed && corners.length > 0) {
    const first = corners[0]!;
    const turned = [...points.slice(first), ...points.slice(0, first), points[first]!];
    const shifted = corners.map((c) => (c - first + points.length) % points.length);
    return smooth(turned, perSpan, { corners: [...shifted, turned.length - 1] }).slice(0, -1);
  }
  if (!closed && corners.some((c) => c > 0 && c < points.length - 1)) {
    const cut = corners.find((c) => c > 0 && c < points.length - 1)!;
    const rest = corners.filter((c) => c > cut).map((c) => c - cut);
    return [
      ...smooth(points.slice(0, cut + 1), perSpan).slice(0, -1),
      ...smooth(points.slice(cut), perSpan, { corners: rest }),
    ];
  }
  const n = points.length;
  const at = (i: number): Point => {
    if (closed) return points[(i + n) % n]!;
    if (i < 0) return [2 * points[0]![0] - points[1]![0], 2 * points[0]![1] - points[1]![1]];
    if (i >= n)
      return [2 * points[n - 1]![0] - points[n - 2]![0], 2 * points[n - 1]![1] - points[n - 2]![1]];
    return points[i]!;
  };
  const out: Point[] = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const p = [at(i - 1), at(i), at(i + 1), at(i + 2)] as const;
    const gap = (a: Point, b: Point) => Math.max(1e-3, Math.hypot(a[0] - b[0], a[1] - b[1]) ** 0.5);
    const k1 = gap(p[0], p[1]);
    const k2 = k1 + gap(p[1], p[2]);
    const k3 = k2 + gap(p[2], p[3]);
    for (let j = 0; j < perSpan; j++) {
      const s = k1 + ((k2 - k1) * j) / perSpan;
      const axis = (q: 0 | 1) => {
        const a1 = ((k1 - s) * p[0][q] + s * p[1][q]) / k1;
        const a2 = ((k2 - s) * p[1][q] + (s - k1) * p[2][q]) / (k2 - k1);
        const a3 = ((k3 - s) * p[2][q] + (s - k2) * p[3][q]) / (k3 - k2);
        const b1 = ((k2 - s) * a1 + s * a2) / k2;
        const b2 = ((k3 - s) * a2 + (s - k1) * a3) / (k3 - k1);
        return ((k2 - s) * b1 + (s - k1) * b2) / (k2 - k1);
      };
      out.push([axis(0), axis(1)]);
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

/** `points` turned by `degrees` about `centre`. */
export function turned(points: readonly Point[], degrees: number, centre: Point): Point[] {
  const c = Math.cos(degrees * DEG);
  const s = Math.sin(degrees * DEG);
  return points.map(([x, y]) => [
    centre[0] + (x - centre[0]) * c - (y - centre[1]) * s,
    centre[1] + (x - centre[0]) * s + (y - centre[1]) * c,
  ]);
}

export function above(points: readonly Point[], limit: (x: number) => number, step = 24): Point[] {
  const out: Point[] = [];
  const n = points.length;
  let exitX: number | null = null;
  const crossing = (a: Point, b: Point): Point => {
    let lo = 0;
    let hi = 1;
    const inside = a[1] < limit(a[0]);
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const x = a[0] + (b[0] - a[0]) * mid;
      const y = a[1] + (b[1] - a[1]) * mid;
      if (y < limit(x) === inside) lo = mid;
      else hi = mid;
    }
    const x = a[0] + (b[0] - a[0]) * lo;
    return [x, limit(x)];
  };
  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    const aIn = a[1] < limit(a[0]);
    const bIn = b[1] < limit(b[0]);
    if (aIn) out.push(a);
    if (aIn && !bIn) {
      const cross = crossing(a, b);
      out.push(cross);
      exitX = cross[0];
    } else if (!aIn && bIn) {
      const cross = crossing(a, b);
      if (exitX !== null) {
        const count = Math.floor(Math.abs(cross[0] - exitX) / step);
        for (let j = 1; j < count; j++) {
          const x = exitX + ((cross[0] - exitX) * j) / count;
          out.push([x, limit(x)]);
        }
      }
      out.push(cross);
    }
  }
  return out;
}

export function written(points: readonly Point[], offset: Point = [0, 0]): [number, number][] {
  return points.map(([x, y]) => [
    Math.round((x - offset[0]) * 10) / 10,
    Math.round((y - offset[1]) * 10) / 10,
  ]);
}
