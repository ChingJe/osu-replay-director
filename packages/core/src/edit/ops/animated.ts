/**
 * Animated values as the edits touch them: reading a property at a time whatever its shape,
 * giving new keyframes ids, and cutting a property in two at a time (a split).
 */

import type { Animated, Crop, Keyframe, Vec2 } from '../edit-timeline.ts';
import { cropAt, numberAt, vec2At } from '../keyframes.ts';

/** A property whose value is one number, a pair or four numbers. */
export type AnyAnimated = Animated<number> | Animated<Vec2> | Animated<Crop>;
type Shape = 'number' | 'vec2' | 'crop';

/** The shape of a property by name. */
export function shapeOf(property: string): Shape {
  return property === 'position' ? 'vec2' : property === 'crop' ? 'crop' : 'number';
}

/** The value of `animated` at `at` (in its keys' time). */
export function valueAt(animated: AnyAnimated, shape: Shape, at: number): number | Vec2 | Crop {
  if (shape === 'vec2') return vec2At(animated as Animated<Vec2>, at);
  if (shape === 'crop') return cropAt(animated as Animated<Crop>, at);
  return numberAt(animated as Animated<number>, at);
}

/** Whether an animated value is the constant `value` (no keys). */
export function isConstant<T>(animated: Readonly<Animated<T>>, value: T): boolean {
  return animated.keys.length === 0 && JSON.stringify(animated.value) === JSON.stringify(value);
}

/** A copy of a value, so keys and values never share an array. */
export function copyValue<T extends number | Vec2 | Crop>(value: T): T {
  return (Array.isArray(value) ? [...value] : value) as T;
}

/** A key id not used by the property's keys (`k1`, `k2`…). */
export function freshKeyId(keys: readonly { id: string }[]): string {
  const used = new Set(keys.map((key) => key.id));
  let n = keys.length + 1;
  while (used.has(`k${n}`)) n++;
  return `k${n}`;
}

const LINEAR: Keyframe<number>['curve'] = [0, 0, 1, 1];

/**
 * Cuts a property at `at` (in its keys' time) into the part before (left) and the part after
 * (right, its keys counted from the cut): each side gets a key at the cut with the value there,
 * so both look as before. Without keys nothing changes. A bezier segment cut in two is two
 * segments of the same curve (exact for linear and hold, close for the others).
 */
export function splitAnimated(
  left: AnyAnimated,
  right: AnyAnimated,
  shape: Shape,
  at: number,
  epsilon: number,
): void {
  const keys = left.keys as Keyframe<number | Vec2 | Crop>[];
  if (keys.length === 0) return;
  const value = valueAt(left, shape, at);
  let before = -1;
  for (let index = 0; index < keys.length; index++)
    if (keys[index]!.at <= at + epsilon) before = index;
  const onKey = before >= 0 && Math.abs(keys[before]!.at - at) <= epsilon;
  const curve = (before >= 0 ? keys[before]!.curve : LINEAR) as Keyframe<number>['curve'];
  const earlier = keys.slice(0, before + 1);
  const later = keys.slice(before + 1);
  const leftKeys = [...earlier];
  if (!onKey) {
    leftKeys.push({ id: freshKeyId(keys), at, value: copyValue(value), curve });
  }
  const first: Keyframe<number | Vec2 | Crop> = onKey
    ? { ...keys[before]!, value: copyValue(keys[before]!.value), at: 0 }
    : { id: freshKeyId(keys), at: 0, value: copyValue(value), curve };
  const rightKeys = [
    first,
    ...later.map((key) => ({ ...key, value: copyValue(key.value), at: key.at - at })),
  ];
  (left as Animated<number | Vec2 | Crop>).keys = leftKeys;
  (right as Animated<number | Vec2 | Crop>).keys = rightKeys;
}
