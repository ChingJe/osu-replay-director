/** Small vector helpers of the natural cursor (positions are `[x, y]` pairs). */

import { clamp } from '../../math.ts';
import type { Vec } from './types.ts';

export const len = (v: Vec): number => Math.hypot(v[0], v[1]);
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1];
/** The z part of `a` × `b`: its sign says which side of `a` `b` points to. */
export const cross = (a: Vec, b: Vec): number => a[0] * b[1] - a[1] * b[0];

/** `v` of length 1, or [0, 0] when it is (almost) zero. */
export function unit(v: Vec): Vec {
  const l = len(v);
  return l > 1e-9 ? [v[0] / l, v[1] / l] : [0, 0];
}

/** `v` rotated by `angle` radians. */
export function rotate(v: Vec, angle: number): Vec {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}

/** Signed angle from unit `a` to unit `b` (radians, -pi..pi). */
export function angleBetween(a: Vec, b: Vec): number {
  return Math.atan2(a[0] * b[1] - a[1] * b[0], clamp(dot(a, b), -1, 1));
}

/** `v` shortened to at most `limit` long. */
export function capLength(v: Vec, limit: number): Vec {
  const l = len(v);
  return l > limit ? mul(v, limit / l) : v;
}
