/**
 * Building and reading `GainCurve`s: straight lines between points, the first and last gains held
 * outside them. An empty curve is a constant 1.
 */

import { partitionPoint } from '../math.ts';

/** A gain over time: straight lines between the points (video ms); before the first and after the last, their gains. */
export type GainCurve = readonly { readonly at: number; readonly gain: number }[];

type Point = GainCurve[number];

/** Points of an equal-power fade: enough lines that the curve is within 0.3 % of sine and cosine. */
const EQUAL_POWER_STEPS = 16;

/** The gain of `curve` at `at`. */
export function gainAt(curve: GainCurve, at: number): number {
  const count = curve.length;
  if (count === 0) return 1;
  const first = curve[0]!;
  if (at <= first.at) return first.gain;
  const last = curve[count - 1]!;
  if (at >= last.at) return last.gain;
  // The last point at or before `at`.
  // Not below 0, which is where a NaN time (before nothing) is read.
  const low = Math.max(0, partitionPoint(count, (index) => curve[index]!.at <= at) - 1);
  return between(curve[low]!, curve[low + 1]!, at);
}

function between(a: Point, b: Point, at: number): number {
  if (b.at <= a.at) return b.gain;
  return a.gain + ((b.gain - a.gain) * (at - a.at)) / (b.at - a.at);
}

/** 0 at `start` rising to 1 at `end`; a constant 1 when `end` is not after `start`. */
export function rampUp(start: number, end: number): GainCurve {
  return end > start
    ? [
        { at: start, gain: 0 },
        { at: end, gain: 1 },
      ]
    : [];
}

/** 1 at `start` falling to 0 at `end`; a constant 1 (no fade) when `end` is not after `start`. */
export function rampDown(start: number, end: number): GainCurve {
  return end > start
    ? [
        { at: start, gain: 1 },
        { at: end, gain: 0 },
      ]
    : [];
}

/**
 * An equal-power fade from `start` to `end`: sine rising (`in`) or cosine falling (`out`); a
 * constant 1 when `end` is not after `start`.
 */
export function equalPower(start: number, end: number, direction: 'in' | 'out'): GainCurve {
  if (!(end > start)) return [];
  const points: Point[] = [];
  for (let step = 0; step <= EQUAL_POWER_STEPS; step++) {
    const u = step / EQUAL_POWER_STEPS;
    const angle = (Math.PI / 2) * (direction === 'in' ? u : 1 - u);
    points.push({ at: start + (end - start) * u, gain: Math.sin(angle) });
  }
  return points;
}

/** The lower of two curves at every instant, as a curve. */
export function minCurve(a: GainCurve, b: GainCurve): GainCurve {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const times = [...new Set([...a, ...b].map((point) => point.at))].sort((x, y) => x - y);
  const points: Point[] = [];
  const push = (at: number): void => {
    points.push({ at, gain: Math.min(gainAt(a, at), gainAt(b, at)) });
  };
  for (let i = 0; i < times.length; i++) {
    const at = times[i]!;
    if (i > 0) {
      // Where the two lines cross between two points, the lower one changes.
      const previous = times[i - 1]!;
      const before = gainAt(a, previous) - gainAt(b, previous);
      const after = gainAt(a, at) - gainAt(b, at);
      if (before * after < 0) push(previous + ((at - previous) * before) / (before - after));
    }
    push(at);
  }
  return points;
}

/**
 * Writes the gain of `curve` for `count` successive frames to `out`, frame `i` at
 * `(firstFrame + i) * msPerFrame`. Each value depends on its frame alone (not on where a block
 * starts), so a mix rendered in blocks of any size gives the same samples.
 */
export function fillGains(
  curve: GainCurve,
  firstFrame: number,
  msPerFrame: number,
  out: Float32Array,
  count: number,
): void {
  if (curve.length === 0) {
    out.fill(1, 0, count);
    return;
  }
  // The segment of the curve the frames are in only moves forward.
  let index = 0;
  for (let i = 0; i < count; i++) {
    const at = (firstFrame + i) * msPerFrame;
    while (index < curve.length && curve[index]!.at <= at) index++;
    if (index === 0) out[i] = curve[0]!.gain;
    else if (index === curve.length) out[i] = curve[curve.length - 1]!.gain;
    else out[i] = between(curve[index - 1]!, curve[index]!, at);
  }
}
