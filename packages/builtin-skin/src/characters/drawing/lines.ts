/** The shapes a pen or a brush leaves along a line, as outlines to fill. */

import { curve, lerp, randomFrom } from './points.ts';
import type { Knot, Point } from './points.ts';

/** How a line starts and ends: the share of it that narrows, and to what share of its width. */
export interface Taper {
  readonly start: number;
  readonly end: number;
  readonly startTip: number;
  readonly endTip: number;
}

const TAPER: Taper = { start: 0.25, end: 0.35, startTip: 0.12, endTip: 0.05 };

interface Sides {
  readonly left: Point[];
  readonly right: Point[];
}

/** The two sides of a band along `line`, `width(i)` wide at its point `i`. */
function sidesOf(line: readonly Point[], width: (i: number) => number): Sides {
  const left: Point[] = [];
  const right: Point[] = [];
  line.forEach(([x, y], i) => {
    const before = line[Math.max(0, i - 1)]!;
    const after = line[Math.min(line.length - 1, i + 1)]!;
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    const length = Math.hypot(dx, dy) || 1;
    const half = width(i) / 2;
    left.push([x - (dy / length) * half, y + (dx / length) * half]);
    right.push([x + (dy / length) * half, y - (dx / length) * half]);
  });
  return { left, right };
}

const outline = ({ left, right }: Sides): Point[] => [...left, ...[...right].reverse()];

/** A pen's line along `line`: it narrows at its ends and is a little uneven between. */
export function penLine(line: readonly Point[], width: number, taper?: Partial<Taper>): Point[] {
  const { start, end, startTip, endTip } = { ...TAPER, ...taper };
  const along = [0];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    along.push(along[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = along.at(-1)! || 1;
  const random = randomFrom(3 + Math.round(line[0]![0] * 7 + line[0]![1]));
  const [slow, quick] = [random() * 6, random() * 6];
  const narrowed = (share: number, tip: number): number =>
    lerp(tip, 1, Math.sin((share * Math.PI) / 2));
  return outline(
    sidesOf(line, (i) => {
      const t = along[i]! / length;
      let share = 1;
      if (start > 0 && t < start) share = narrowed(t / start, startTip);
      if (end > 0 && t > 1 - end) share *= narrowed((1 - t) / end, endTip);
      const uneven =
        0.06 * Math.sin(along[i]! / Math.max(47, width * 5) + slow) +
        0.04 * Math.sin(along[i]! / Math.max(19, width * 2.3) + quick);
      return width * share * (1 + uneven);
    }),
  );
}

/** A pen's line along the curve through `knots`. */
export const penCurve = (knots: readonly Knot[], width: number, taper?: Partial<Taper>): Point[] =>
  penLine(curve(knots, 6), width, taper);

/** A leaf along the curve through `knots`, widest at the share `widest` of it. */
export function leaf(knots: readonly Knot[], width: number, widest = 0.4): Point[] {
  const line = curve(knots, 6);
  return outline(
    sidesOf(line, (i) => {
      const t = i / (line.length - 1);
      if (t < widest) return width * Math.sin(((t / widest) * Math.PI) / 2);
      return width * Math.cos((((t - widest) / (1 - widest)) * Math.PI) / 2) ** 1.2;
    }),
  );
}

export interface Ribbon extends Sides {
  readonly middle: Point[];
  readonly outline: Point[];
}

/** A band along the curve through `knots`, `width(t)` wide at the share `t` of it. */
export function ribbon(knots: readonly Knot[], width: (t: number) => number): Ribbon {
  const middle = curve(knots, 8);
  const sides = sidesOf(middle, (i) => width(i / (middle.length - 1)));
  return { ...sides, middle, outline: outline(sides) };
}

const areaOf = (ring: readonly Point[]): number =>
  ring.reduce((sum, [x, y], i) => {
    const next = ring[(i + 1) % ring.length]!;
    return sum + x * next[1] - next[0] * y;
  }, 0);

const turnedOneWay = (ring: Point[]): Point[] => (areaOf(ring) < 0 ? ring.reverse() : ring);

/** An even line round the closed `ring`, with round joins, as pieces that are filled together. */
export function border(ring: readonly Point[], width: number): Point[][] {
  const half = width / 2;
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const joint = Array.from({ length: 20 }, (_, k): Point => {
      const angle = (k / 20) * 2 * Math.PI;
      return [a[0] + half * Math.cos(angle), a[1] + half * Math.sin(angle)];
    });
    if (length < 1e-6) return [joint];
    const [x, y] = [(-(b[1] - a[1]) / length) * half, ((b[0] - a[0]) / length) * half];
    const side: Point[] = [
      [a[0] + x, a[1] + y],
      [b[0] + x, b[1] + y],
      [b[0] - x, b[1] - y],
      [a[0] - x, a[1] - y],
    ];
    return [turnedOneWay(joint), turnedOneWay(side)];
  });
}
