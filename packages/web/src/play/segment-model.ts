/**
 * The segments the user keeps for a video (the segments demo), as pure functions over
 * `Segment[]` (beatmap time, in order, not overlapping, each at least `MIN_SEGMENT_MS`), so the
 * editor's every action is testable and undoable (each returns a new list; the editor keeps the
 * history). Lists that would break those rules are repaired the same way everywhere: segments are
 * clamped to the play, sorted, overlapping ones merged (keeping the first's transition), too
 * short ones dropped.
 */

import type { Segment, Transition } from '@ord/core';

/** The repaired list (see above) within `[playStart, playEnd]`. */
export function normalizeSegments(
  segments: readonly Segment[],
  playStart: number,
  playEnd: number,
): Segment[] {
  void segments;
  void playStart;
  void playEnd;
  throw new Error('not implemented');
}

/** Adds `[start, end]` (either order) with the default transition, then repairs the list. */
export function addSegment(
  segments: readonly Segment[],
  start: number,
  end: number,
  play: { start: number; end: number },
): Segment[] {
  void segments;
  void start;
  void end;
  void play;
  throw new Error('not implemented');
}

/** Splits the segment containing `time` in two there (a cut between them); unchanged when none does or a part would be too short. */
export function splitSegment(segments: readonly Segment[], time: number): Segment[] {
  void segments;
  void time;
  throw new Error('not implemented');
}

/** Removes segment `index`. */
export function removeSegment(segments: readonly Segment[], index: number): Segment[] {
  void segments;
  void index;
  throw new Error('not implemented');
}

/** Sets the transition after segment `index` (or after every segment with `all`). */
export function setTransition(
  segments: readonly Segment[],
  index: number | 'all',
  transition: Transition,
): Segment[] {
  void segments;
  void index;
  void transition;
  throw new Error('not implemented');
}

/**
 * `time` moved to the nearest snap target within `toleranceMs` (the timeline's markers, breaks,
 * object starts and ends, other segments' edges, the playhead), or unchanged.
 */
export function snapTime(time: number, targets: readonly number[], toleranceMs: number): number {
  void time;
  void targets;
  void toleranceMs;
  throw new Error('not implemented');
}
