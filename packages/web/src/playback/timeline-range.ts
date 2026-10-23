/**
 * The span of a playback's timeline, shared by the playback itself and the player's controls.
 */

/** The span of the timeline: from where the playback starts to where everything is judged. */
export interface TimelineRange {
  readonly start: number;
  readonly end: number;
}

/** `time` brought into the timeline. */
export function clampToTimeline(time: number, range: TimelineRange): number {
  return Math.min(range.end, Math.max(range.start, time));
}
