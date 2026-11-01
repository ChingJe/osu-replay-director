/**
 * Pieces shared by the bakers of a group's adjustment: the group's values at a time, the
 * keyframes that cover a span, the events where a composed value can jump, and the frames to
 * sample.
 */

import type { Animated, Keyframe, Vec2 } from '../edit-timeline.ts';
import { MAX_KEYS_PER_PROPERTY } from '../limits.ts';
import { frameTimes } from './group-members.ts';
import { refuse } from './draft.ts';
import { MAX_BAKE_FRAMES } from './simplify.ts';

/** A property with a single keyframe is a constant: its value is the key's. */
export function flat<T>(animated: Readonly<Animated<T>>): Animated<T> {
  if (animated.keys.length !== 1) return animated;
  return { value: animated.keys[0]!.value, keys: [] };
}

/** A copy of a key's value (positions and crops are arrays). */
export function copied<T>(value: T): T {
  return (Array.isArray(value) ? [...value] : value) as T;
}

/**
 * The keys of `animated` that decide its value over video times `from` to `to`: those in between
 * and the ones around them (the last at or before `from`, the first at or after `to`). Their
 * times count from `base`, their values go through `map`; ids and curves stay.
 */
export function keysOver<T, U>(
  animated: Readonly<Animated<T>>,
  from: number,
  to: number,
  base: number,
  map: (value: T) => U,
): Keyframe<U>[] {
  const { keys } = animated;
  let low = 0;
  for (let i = 0; i < keys.length; i++) if (keys[i]!.at <= from) low = i;
  let high = keys.length - 1;
  for (let i = keys.length - 1; i >= 0; i--) if (keys[i]!.at >= to) high = i;
  return keys.slice(low, Math.max(low, high) + 1).map((key) => ({
    id: key.id,
    at: key.at - base,
    value: map(key.value),
    curve: key.curve === 'hold' ? 'hold' : [...key.curve],
  }));
}

/** `animated`, refused when its keys are too many for one property. */
export function withinKeyLimit<T>(animated: Animated<T>, what: string): Animated<T> {
  if (animated.keys.length > MAX_KEYS_PER_PROPERTY) {
    refuse(`Too many keyframes to bake ‘${what}’; simplify the group animation first`);
  }
  return animated;
}

/** An animated value that follows `keys`; refuses when they are too many for one property. */
export function animatedFrom<T>(keys: Keyframe<T>[], what: string): Animated<T> {
  return withinKeyLimit({ value: keys[0]!.value, keys }, what);
}

/** The video times where a property's value jumps: the end of every `hold` segment. */
export function holdEdges(animated: Readonly<Animated<unknown>>, offset: number): number[] {
  const edges: number[] = [];
  const { keys } = animated;
  for (let i = 0; i + 1 < keys.length; i++) {
    if (keys[i]!.curve === 'hold') edges.push(keys[i + 1]!.at + offset);
  }
  return edges;
}

/** Sorted, without repeats. */
export function sortedDistinct(times: readonly number[]): number[] {
  return [...new Set(times)].sort((a, b) => a - b);
}

/** The frames to sample a span at; refuses a span of too many frames. */
export function framesOf(from: number, to: number, frameMs: number, what: string): number[] {
  const times = frameTimes(from, to, frameMs);
  if (times.length > MAX_BAKE_FRAMES) {
    refuse(`‘${what}’ is too long to bake: more than ${MAX_BAKE_FRAMES} frames`);
  }
  return times.length === 0 ? [from] : times;
}

/** `[x + dx, y + dy]`. */
export function plus(a: Readonly<Vec2>, b: Readonly<Vec2>): Vec2 {
  return [a[0] + b[0], a[1] + b[1]];
}
