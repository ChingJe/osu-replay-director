/**
 * Small 2D vector and scalar helpers shared by the beatmap processing, the
 * engine and Auto.
 *
 * Points are `{ x, y }` objects (`Vec2`). The natural cursor keeps its own
 * `[x, y]` tuples (the format of its sampled path) and only shares the
 * scalar helpers.
 */

import type { Vec2 } from './types.ts';

export type Point = Readonly<Vec2>;

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** `v` held between 0 and 1. */
export const clampUnit = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
/** 0 up to `x` = 0, 1 from `x` = 1, smooth in between (zero slope at both ends). */
export function smoothstep(x: number): number {
  const v = clampUnit(x);
  return v * v * (3 - 2 * v);
}

export const point = (x: number, y: number): Vec2 => ({ x, y });
export const sub = (a: Point, b: Point): Vec2 => point(a.x - b.x, a.y - b.y);
export const add = (a: Point, b: Point): Vec2 => point(a.x + b.x, a.y + b.y);
export const scale = (a: Point, k: number): Vec2 => point(a.x * k, a.y * k);
const length = (a: Point): number => Math.hypot(a.x, a.y);
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerpPoint = (a: Point, b: Point, u: number): Vec2 =>
  point(lerp(a.x, b.x, u), lerp(a.y, b.y, u));

/** Rounds to the nearest integer, halves to the even one, like C#'s `Math.Round`. */
export function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

export function distanceSquared(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Unit vector of `a`; (0, 0) for a zero vector. */
export function normalize(a: Point): Vec2 {
  const l = length(a) || 1;
  return point(a.x / l, a.y / l);
}

export function cubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, u: number): Vec2 {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return point(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  );
}

/**
 * The binary search every sorted list is read with: the number of leading indices `0..length-1`
 * for which `isBefore(index)` is true, that is the index of the first one for which it is false
 * (`length` when none is). `isBefore` must be true for a run of indices from 0 and false for the
 * rest. With `isBefore = (i) => list[i] <= x` it is the upper bound of `x` (the count of entries
 * at or before it); with `list[i] < x`, the lower bound.
 */
export function partitionPoint(length: number, isBefore: (index: number) => boolean): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (isBefore(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The index of the last of `times` (in ascending order) that is at or before `time`; -1 when
 * there is none. Of equal times, the last one.
 */
export function lastIndexAtOrBefore(times: readonly number[], time: number): number {
  return partitionPoint(times.length, (index) => times[index]! <= time) - 1;
}
