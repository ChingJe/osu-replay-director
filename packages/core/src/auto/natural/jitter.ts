/**
 * The irregular wobble of a moving hand.
 *
 * Measured on top players' moves between hits (resampled at 60 Hz, the
 * residual from a smooth cubic fit of each move): the cursor wobbles
 * around a smooth path by an amount that grows with its speed, mostly
 * along the path (about 1.6 ms of motion, root mean square) and less
 * across it (0.6 to 0.9 ms on fast moves, relatively more on slow ones),
 * with about one change of turning direction per fast move and three on
 * slow ones. A cursor at rest only has the tremor.
 *
 * Here: independent normal values at knots in real time (40 ms apart
 * along the path, 80 ms across it), linear in between, scaled by the
 * path's speed (across, by a lower power of it). Smaller and slower than
 * measured: the measured amount looks like a hand changing its course too
 * often. A function of the time alone (per seed), so a part of a map
 * computed alone matches the whole map.
 */

import { lerp } from '../../math.ts';
import { add, len, mul, sub } from './geometry.ts';
import { smoothstep } from './interpolate.ts';
import { P_JITTER, gauss } from './random.ts';
import { streamShare } from './flow.ts';
import type { Piece, Vec } from './types.ts';

/** Knot spacing (real ms) along the path. */
const KNOT_ALONG = 40;
/** Knot spacing (real ms) across it: slower, or a fast move would change its turning too often. */
const KNOT_ACROSS = 80;
/**
 * Spread at the knots along the path (real ms of motion) and across it (px
 * at 1 px per real ms); linear interpolation between independent knots
 * lowers the root mean square seen at random times.
 */
const ALONG = 3;
const ACROSS = 2.4;
/** The sideways wobble grows as this power of the speed (px per real ms). */
const ACROSS_POWER = 0.6;

/** How long (real ms) the wobble of a move fades in after leaving an object and out before a press. */
const FADE = 8;

/**
 * The wobble along the path and across it in streams, as a share of that
 * elsewhere: players' paths through a stream flow at an even speed on one
 * curve, while their jumps meander (the largest sideways offset over the
 * middle of a jump is 0.042 of its length, median).
 */
const STREAM_ALONG = 0.4;
const STREAM_ACROSS = 0.5;

/**
 * A span of moving: from `t0` to `t1`, with the wobble along the path
 * scaled by `along` and across it by `across` (in streams players' speed
 * stays more even: the frame-to-frame change of the speed is 0.2 of the
 * mean, median, against 0.26 with the full wobble).
 */
export type MovingSpan = readonly [t0: number, t1: number, along: number, across: number];

/**
 * The moving spans of the way through a gap (`pieces`, in order) of
 * `gapReal` real ms over `spacing` radii: the pieces but the waiting (a
 * resting cursor does not wobble), with less wobble in a stream (see
 * `streamShare`), that less scaled by `streamJitter`.
 */
export function gapSpans(
  pieces: readonly Piece[],
  gapReal: number,
  spacing: number,
  streamJitter: number,
): MovingSpan[] {
  const stream = streamShare(gapReal, spacing);
  const along = lerp(1, STREAM_ALONG * streamJitter, stream);
  const across = lerp(1, STREAM_ACROSS * streamJitter, stream);
  const spans: MovingSpan[] = [];
  let span: MovingSpan | null = null;
  for (const piece of pieces) {
    if (piece.waiting) {
      if (span) spans.push(span);
      span = null;
    } else span = [span ? span[0] : piece.t0, piece.t1, along, across];
  }
  if (span) spans.push(span);
  return spans;
}

/**
 * The wobble added to `path` at a time: only during the `moving` spans
 * (from leaving an object to the next press, in order), faded in and out
 * at their ends; presses and objects keep their exact paths.
 */
export function motionJitter(
  seed: number,
  rate: number,
  path: (time: number) => Vec,
  moving: readonly MovingSpan[],
): (time: number) => Vec {
  const weight = movingWeight(moving, FADE * rate);
  /** Piecewise-linear noise with knots `spacing` real ms apart, from the `k`-th normal draw. */
  const noise = (time: number, spacing: number, k: 0 | 1): number => {
    const u = time / (spacing * rate);
    const j = Math.floor(u);
    const a = gauss(seed, j, P_JITTER, k);
    const b = gauss(seed, j + 1, P_JITTER, k);
    return a + (b - a) * (u - j);
  };
  return (time) => {
    const [w, alongScale, acrossScale] = weight(time);
    if (w <= 0) return [0, 0];
    const h = 2 * rate;
    const v = mul(sub(path(time + h), path(time - h)), 1 / (2 * h));
    const speed = len(v);
    if (speed < 1e-6) return [0, 0];
    // px per real ms
    const real = speed * rate;
    const t: Vec = [v[0] / speed, v[1] / speed];
    const n: Vec = [-t[1], t[0]];
    const along = noise(time, KNOT_ALONG, 0);
    const across = noise(time, KNOT_ACROSS, 1);
    // Across, it grows more slowly than the speed: slow moves meander too.
    const sideways = ACROSS * acrossScale * real ** ACROSS_POWER;
    return mul(add(mul(t, along * ALONG * alongScale * real), mul(n, across * sideways)), w);
  };
}

/**
 * 1 inside the moves between objects, 0 outside, faded in and out over
 * `fade` ms at their ends (the presses and objects keep their exact
 * paths); with the span's scales of the wobble along the path and across it.
 */
function movingWeight(
  moving: readonly MovingSpan[],
  fade: number,
): (time: number) => readonly [number, number, number] {
  return (time) => {
    let lo = 0;
    let hi = moving.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (moving[mid]![0] <= time) lo = mid;
      else hi = mid - 1;
    }
    const span = moving[lo];
    if (!span || time <= span[0] || time >= span[1]) return [0, 1, 1];
    const ease = (x: number): number => smoothstep(x / fade);
    return [ease(time - span[0]) * ease(span[1] - time), span[2], span[3]];
  };
}
