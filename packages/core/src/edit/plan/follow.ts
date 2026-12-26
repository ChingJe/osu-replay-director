/**
 * Where a background that follows the cursor is at a video time. It depends on the time alone, so
 * that an export started anywhere and the subframes of a motion blur agree.
 */

import { clamp, partitionPoint, smoothstep } from '../../math.ts';
import type { Vec2 } from '../../types.ts';
import { clipEnd, TIME_EPSILON } from '../clips.ts';
import { cursorAt } from '../cursor-path.ts';
import type { EditTimeline, FailClip, PlayfieldClip } from '../edit-timeline.ts';
import type { PictureShift } from '../frame-plan.ts';
import { extentOf, factsOf, playOf } from '../plays.ts';
import type { PlaysFacts } from '../plays.ts';

/** The cursor is averaged this far to each side of the time, video ms. */
const HALF_WINDOW_MS = 350;
/** The shift comes in over this much of a stretch of play, and goes over as much, video ms. */
const EASE_MS = 500;

interface Shown {
  readonly clip: PlayfieldClip | FailClip;
  readonly end: number;
}

function playClips(timeline: Readonly<EditTimeline>): Shown[] {
  return timeline.video.flatMap((track) =>
    (track.disabled ? [] : track.clips).flatMap((clip) =>
      !clip.disabled && (clip.kind === 'playfield' || clip.kind === 'fail')
        ? [{ clip, end: clipEnd(clip, timeline.clockRate) }]
        : [],
    ),
  );
}

/** The stretch around `time` with a play on screen all along; null when none is at `time`. */
function stretchAt(shown: readonly Shown[], time: number): { start: number; end: number } | null {
  let start = Number.NaN;
  let end = Number.NEGATIVE_INFINITY;
  for (const each of shown.toSorted((a, b) => a.clip.start - b.clip.start)) {
    if (each.clip.start > end + TIME_EPSILON) {
      if (time < end) break;
      start = each.clip.start;
    }
    end = Math.max(end, each.end);
  }
  return time >= start && time < end ? { start, end } : null;
}

/**
 * The integral of a line of places times the window, a raised cosine of video ms from the time
 * asked about, taken piece by piece. It is exact, so that the result moves evenly as the time does.
 */
class WindowIntegral {
  x = 0;
  y = 0;
  weight = 0;
  // The end of the line so far, with the window's first and second antiderivatives there.
  private s = 0;
  private cx = 0;
  private cy = 0;
  private w = 0;
  private v = 0;

  moveTo(s: number, x: number, y: number): void {
    const k = HALF_WINDOW_MS / Math.PI;
    this.s = s;
    this.cx = x;
    this.cy = y;
    this.w = (s + Math.sin(s / k) * k) / 2;
    this.v = ((s * s) / 2 - Math.cos(s / k) * k * k) / 2;
  }

  lineTo(s: number, x: number, y: number): void {
    const { s: s0, cx: x0, cy: y0, w: w0, v: v0 } = this;
    this.moveTo(s, x, y);
    // By parts. The difference quotient loses its digits on a piece of no length.
    const mean = Math.abs(s - s0) > 1e-3 ? (this.v - v0) / (s - s0) : (this.w + w0) / 2;
    this.x += x * this.w - x0 * w0 - (x - x0) * mean;
    this.y += y * this.w - y0 * w0 - (y - y0) * mean;
    this.weight += this.w - w0;
  }
}

/**
 * Adds what `shown` draws from video time `from` to `to`, both within the clip, to `sum`, whose
 * times are counted from `time`.
 */
function addPlay(
  sum: WindowIntegral,
  { clip }: Shown,
  { from, to, time }: { from: number; to: number; time: number },
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlaysFacts>,
): void {
  const { cursor: path, play } = factsOf(facts, playOf(clip));
  if (path === undefined || path.times.length === 0) {
    sum.moveTo(from - time, 0, 0);
    sum.lineTo(to - time, 0, 0);
    return;
  }
  const range = extentOf(timeline, playOf(clip));
  const rate = timeline.clockRate;
  // The beatmap time is held within these, and a fail holds it at the upper one.
  const high = Math.min(range.end, play.failTime ?? range.end);
  const low = clip.kind === 'fail' ? high : Math.min(range.start, high);
  const inPoint = clip.kind === 'fail' ? high : clip.inPoint;
  const beatmapAt = (video: number) => clamp(inPoint + (video - clip.start) * rate, low, high);
  const bends = [low, high]
    .map((held) => clip.start + (held - inPoint) / rate)
    .filter((video) => video > from && video < to);
  const { times, xs, ys } = path;
  let start = from;
  for (const end of [...bends, to]) {
    const first = beatmapAt(start);
    const last = beatmapAt(end);
    const begin = cursorAt(path, first)!;
    sum.moveTo(start - time, begin.x, begin.y);
    let i = partitionPoint(times.length, (n) => times[n]! <= first);
    for (; i < times.length && times[i]! <= last; i += 1) {
      sum.lineTo(start - time + (times[i]! - first) / rate, xs[i]!, ys[i]!);
    }
    const finish = cursorAt(path, last)!;
    sum.lineTo(end - time, finish.x, finish.y);
    start = end;
  }
}

export function pictureShiftOf({ x, y }: Vec2, follow: number): PictureShift {
  return { x: x * follow, y: y * follow, zoom: 1 + 2 * follow };
}

/**
 * How far to the cursor's side the picture is at video time `time`: -1 to 1 each way, the cursor's
 * path averaged around the time, of the play on the lowest track where several are on screen.
 */
export function cursorShiftAt(
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlaysFacts>,
  time: number,
): Vec2 {
  const still = { x: 0, y: 0 };
  const shown = playClips(timeline);
  const stretch = stretchAt(shown, time);
  if (stretch === null) return still;
  const from = Math.max(time - HALF_WINDOW_MS, stretch.start);
  const to = Math.min(time + HALF_WINDOW_MS, stretch.end);
  const near = shown.filter((each) => each.end > from && each.clip.start < to);
  const inside = near
    .flatMap((each) => [each.clip.start, each.end])
    .filter((edge) => edge > from && edge < to)
    .sort((a, b) => a - b);
  const sum = new WindowIntegral();
  let start = from;
  for (const end of [...inside, to]) {
    const middle = (start + end) / 2;
    const play = near.find((each) => middle >= each.clip.start && middle < each.end);
    if (play !== undefined && end > start) {
      addPlay(sum, play, { from: start, to: end, time }, timeline, facts);
    }
    start = end;
  }
  if (sum.weight <= 0) return still;
  const eased = smoothstep(Math.min(time - stretch.start, stretch.end - time) / EASE_MS);
  return { x: (sum.x * eased) / sum.weight, y: (sum.y * eased) / sum.weight };
}
