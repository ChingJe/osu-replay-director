/**
 * Turning a value sampled at every frame into a few keyframes: Douglas–Peucker over the samples,
 * with a fixed tolerance per property, so the keyframes' straight lines come within the
 * tolerance of every sample. A jump between two samples is kept as a jump (a `hold` keyframe),
 * never smoothed into a ramp. Only additions, multiplications and comparisons in a fixed order,
 * so every computer gets the same keyframes.
 *
 * The keyframes are exact on the sampled frames (within the tolerance); between two frames the
 * baked value is a straight line between samples, so a sub-frame of a motion-blurred frame may
 * differ from the composed value by up to one frame's movement of the animation.
 */

import type { Animated, Keyframe } from '../edit-timeline.ts';

/** How far the baked value may be from the composed one at any frame. */
export const BAKE_TOLERANCE = Object.freeze({
  opacity: 1 / 1024,
  /** Reference pixels. */
  position: 0.05,
  scale: 1e-4,
  /** Degrees. */
  rotation: 0.01,
  /** dB. */
  volume: 0.05,
});

/** More frames than this in one baked span are refused (the cost grows with them). */
export const MAX_BAKE_FRAMES = 150_000;

const LINEAR: [number, number, number, number] = [0, 0, 1, 1];

/** A sampled value: one or two numbers. */
type Sampled = readonly number[];

function distance(a: Sampled, b: Sampled): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i]! - b[i]!) ** 2;
  return Math.sqrt(sum);
}

/**
 * The samples worth keeping: indexes into `times`, ascending. `jumps[i]` says the value jumps
 * between sample `i` and `i + 1`: the run before it and the run after it are simplified on their
 * own, and both samples at the jump are kept. Every sample is within `tolerance` of the straight
 * line between the kept samples around it.
 */
export function keptSamples(
  times: readonly number[],
  values: readonly Sampled[],
  jumps: readonly boolean[],
  tolerance: number,
): number[] {
  const count = times.length;
  const keep = new Uint8Array(count);
  let first = 0;
  for (let i = 0; i < count; i++) {
    if (i < count - 1 && !jumps[i]) continue;
    // The run is first..i.
    keep[first] = 1;
    keep[i] = 1;
    const spans: [number, number][] = [[first, i]];
    while (spans.length > 0) {
      const [from, to] = spans.pop()!;
      if (to - from < 2) continue;
      const a = values[from]!;
      const b = values[to]!;
      const width = times[to]! - times[from]!;
      let worst = -1;
      let worstGap = tolerance;
      for (let k = from + 1; k < to; k++) {
        const u = (times[k]! - times[from]!) / width;
        const line = a.map((x, axis) => x + (b[axis]! - x) * u);
        const gap = distance(values[k]!, line);
        if (gap > worstGap) {
          worstGap = gap;
          worst = k;
        }
      }
      if (worst < 0) continue;
      keep[worst] = 1;
      spans.push([from, worst], [worst, to]);
    }
    first = i + 1;
  }
  const kept: number[] = [];
  for (let i = 0; i < count; i++) if (keep[i]) kept.push(i);
  return kept;
}

/** Which gaps between samples hold a jump: an event in `(times[i], times[i + 1]]` and a change over `tolerance`. */
export function findJumps(
  times: readonly number[],
  values: readonly Sampled[],
  events: readonly number[],
  tolerance: number,
): boolean[] {
  const jumps: boolean[] = new Array<boolean>(times.length).fill(false);
  let next = 0;
  for (let i = 0; i + 1 < times.length; i++) {
    while (next < events.length && events[next]! <= times[i]!) next++;
    if (next < events.length && events[next]! <= times[i + 1]!) {
      jumps[i] = distance(values[i]!, values[i + 1]!) > tolerance;
    }
  }
  return jumps;
}

/**
 * The property that reproduces `values` (one or two numbers each, sampled at `times`, video ms) from a
 * clip (or group) whose keys count from `base`: constant when the values never leave `tolerance`
 * of the first one and do not jump, else straight keyframes, with `hold` before each jump.
 * `make` turns a sample into the property's value type.
 */
export function sampledProperty<T>(
  times: readonly number[],
  values: readonly Sampled[],
  jumps: readonly boolean[],
  tolerance: number,
  base: number,
  make: (sample: Sampled) => T,
): Animated<T> {
  const first = values[0]!;
  if (!jumps.some(Boolean) && values.every((value) => distance(value, first) <= tolerance)) {
    return { value: make(first), keys: [] };
  }
  const kept = keptSamples(times, values, jumps, tolerance);
  const keys: Keyframe<T>[] = kept.map((index, n) => ({
    id: `k${n + 1}`,
    at: times[index]! - base,
    value: make(values[index]!),
    curve: jumps[index] ? 'hold' : [...LINEAR],
  }));
  return { value: keys[0]!.value, keys };
}
