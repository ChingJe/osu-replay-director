/**
 * The segments the user keeps for a video (the segments demo), as pure functions over
 * `Segment[]` (beatmap time, in order, not overlapping, each at least `MIN_SEGMENT_MS`), so the
 * editor's every action is testable and undoable (each returns a new list; the editor keeps the
 * history). Lists that would break those rules are repaired the same way everywhere: segments are
 * clamped to the play, sorted, overlapping ones merged (keeping the first's transition), too
 * short ones dropped.
 */

import { DEFAULT_TRANSITION, MIN_SEGMENT_MS } from '@ord/core';
import type { Segment, Transition } from '@ord/core';

/** A copy of `segment` that shares nothing with it. */
function copy(segment: Segment): Segment {
  return { start: segment.start, end: segment.end, transition: { ...segment.transition } };
}

/** The repaired list (see above) within `[playStart, playEnd]`. */
export function normalizeSegments(
  segments: readonly Segment[],
  playStart: number,
  playEnd: number,
): Segment[] {
  const clamped: Segment[] = [];
  for (const segment of segments) {
    const start = Math.max(playStart, segment.start);
    const end = Math.min(playEnd, segment.end);
    // NaN fails the comparison too.
    if (!(end - start >= MIN_SEGMENT_MS)) continue;
    clamped.push({ start, end, transition: { ...segment.transition } });
  }
  // A stable sort: of two segments that start together, the first listed comes first.
  clamped.sort((a, b) => a.start - b.start);
  const result: Segment[] = [];
  for (const segment of clamped) {
    const last = result[result.length - 1];
    if (last && segment.start < last.end) last.end = Math.max(last.end, segment.end);
    else result.push(segment);
  }
  return result;
}

/** Adds `[start, end]` (either order) with the default transition, then repairs the list. */
export function addSegment(
  segments: readonly Segment[],
  start: number,
  end: number,
  play: { start: number; end: number },
): Segment[] {
  const added: Segment = {
    start: Math.min(start, end),
    end: Math.max(start, end),
    transition: { ...DEFAULT_TRANSITION },
  };
  return normalizeSegments([...segments, added], play.start, play.end);
}

/** Splits the segment containing `time` in two there (a cut between them); unchanged when none does or a part would be too short. */
export function splitSegment(segments: readonly Segment[], time: number): Segment[] {
  const index = segments.findIndex((segment) => segment.start < time && time < segment.end);
  const result = segments.map(copy);
  const target = result[index];
  if (!target || time - target.start < MIN_SEGMENT_MS || target.end - time < MIN_SEGMENT_MS) {
    return result;
  }
  const second: Segment = { start: time, end: target.end, transition: target.transition };
  result.splice(
    index,
    1,
    { start: target.start, end: time, transition: { ...DEFAULT_TRANSITION } },
    second,
  );
  return result;
}

/** Removes segment `index`. */
export function removeSegment(segments: readonly Segment[], index: number): Segment[] {
  return segments.filter((_, i) => i !== index).map(copy);
}

/** Sets the transition after segment `index` (or after every segment with `all`). */
export function setTransition(
  segments: readonly Segment[],
  index: number | 'all',
  transition: Transition,
): Segment[] {
  return segments.map((segment, i) =>
    index === 'all' || i === index
      ? { ...copy(segment), transition: { ...transition } }
      : copy(segment),
  );
}

/**
 * `time` moved to the nearest snap target within `toleranceMs` (the timeline's markers, breaks,
 * object starts and ends, other segments' edges, the playhead), or unchanged.
 */
export function snapTime(time: number, targets: readonly number[], toleranceMs: number): number {
  let best = time;
  let bestDistance = Number.POSITIVE_INFINITY;
  // The nearest; of two as near, the first listed.
  for (const target of targets) {
    const distance = Math.abs(target - time);
    if (distance <= toleranceMs && distance < bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}
