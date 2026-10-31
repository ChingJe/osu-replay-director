/**
 * Reading animated values: a property's value at an instant, from its keyframes and their curves.
 * The preview and the export use these same functions, and they use plain IEEE arithmetic in a
 * fixed order, so every computer gets the same values.
 */

import type { Animated, Crop, Curve, Vec2 } from './edit-timeline.ts';

/** Bisection steps of {@link bezierProgress}: 2⁻⁴⁰ is far below any visible difference. */
const BEZIER_STEPS = 40;

/**
 * How far a curve has gone at `u` (0–1 of the way between two keys): 0 for `hold` (the value stays
 * until the next key), else the y of the CSS cubic Bézier whose x is `u`. x(t) is found by exactly
 * {@link BEZIER_STEPS} bisections (no early stop), so the result does not depend on rounding
 * luck. A curve whose control points lie on the diagonal (x1 = y1 and x2 = y2: linear) returns
 * `u` itself, as y(t) = x(t) there.
 */
export function bezierProgress(curve: Curve, u: number): number {
  if (curve === 'hold') return 0;
  const at = Math.min(1, Math.max(0, u));
  const [x1, y1, x2, y2] = curve;
  if (x1 === y1 && x2 === y2) return at;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  let low = 0;
  let high = 1;
  let t = at;
  for (let step = 0; step < BEZIER_STEPS; step++) {
    const x = ((ax * t + bx) * t + cx) * t;
    if (x < at) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return ((ay * t + by) * t + cy) * t;
}

/** Mixes two values of a property by `amount` (0: `a`, 1: `b`), component by component. */
type Mix<T> = (a: T, b: T, amount: number) => T;

function mixNumber(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

function mixVec2(a: Vec2, b: Vec2, amount: number): Vec2 {
  return [mixNumber(a[0], b[0], amount), mixNumber(a[1], b[1], amount)];
}

function mixCrop(a: Crop, b: Crop, amount: number): Crop {
  return [
    mixNumber(a[0], b[0], amount),
    mixNumber(a[1], b[1], amount),
    mixNumber(a[2], b[2], amount),
    mixNumber(a[3], b[3], amount),
  ];
}

/**
 * The value of `animated` at `at` (in its keys' time: ms from the clip's start for a clip's
 * property, video time for a group's): `value` without keys; the first key's before it, the last
 * key's from it on; in between, the earlier key's curve. Angles are not wrapped.
 */
function valueAt<T>(animated: Readonly<Animated<T>>, at: number, mix: Mix<T>): T {
  const { keys } = animated;
  const count = keys.length;
  if (count === 0) return animated.value;
  const first = keys[0]!;
  if (!(at > first.at)) return first.value;
  const last = keys[count - 1]!;
  if (at >= last.at) return last.value;
  // The last key at or before `at`.
  let low = 0;
  let high = count - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (keys[middle]!.at <= at) low = middle;
    else high = middle;
  }
  const from = keys[low]!;
  const to = keys[high]!;
  if (from.curve === 'hold') return from.value;
  return mix(from.value, to.value, bezierProgress(from.curve, (at - from.at) / (to.at - from.at)));
}

/**
 * A number property (scale, rotation, opacity, volume) at `at`.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function numberAt(animated: Readonly<Animated<number>>, at: number): number {
  return valueAt(animated, at, mixNumber);
}

/**
 * A position at `at`, each component on its own.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function vec2At(animated: Readonly<Animated<Vec2>>, at: number): Vec2 {
  const value = valueAt(animated, at, mixVec2);
  return [value[0], value[1]];
}

/**
 * A crop at `at`, each side on its own.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function cropAt(animated: Readonly<Animated<Crop>>, at: number): Crop {
  const value = valueAt(animated, at, mixCrop);
  return [value[0], value[1], value[2], value[3]];
}

/** A property that holds `value` (no keys). */
export function fixed<T>(value: T): Animated<T> {
  return { value, keys: [] };
}
