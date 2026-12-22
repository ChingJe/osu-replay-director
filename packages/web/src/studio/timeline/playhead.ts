/**
 * Where a playback's time is in the video: the video time of beatmap time `time` in the plays of
 * the edit time line, so that the studio's playhead follows the player while it plays.
 */

import { clipEnd, failureClip } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip } from '@ord/core/edit';
import type { Moment } from '../../render/types.ts';
import { enabledPlays } from './regions.ts';

/** How long before the end of a clip its last picture is taken, ms: at the end the next clip shows. */
const LAST_PICTURE_MS = 1;

/**
 * The play that beatmap time `time` is shown in: the first enabled one that contains it, on the
 * lowest track that has one. The end of a play is part of it only when no play goes on from there.
 */
function playAt(timeline: Readonly<EditTimeline>, time: number): PlayfieldClip | undefined {
  const plays = enabledPlays(timeline);
  return (
    plays.find((clip) => time >= clip.inPoint && time < clip.outPoint) ??
    plays.find((clip) => time === clip.outPoint)
  );
}

/** The video time at which beatmap time `time` is shown; null when no enabled play shows it. */
export function videoTimeOfBeatmap(timeline: Readonly<EditTimeline>, time: number): number | null {
  const clip = playAt(timeline, time);
  return clip === undefined ? null : clip.start + (time - clip.inPoint) / timeline.clockRate;
}

/**
 * The moment of the video the player shows at beatmap time `time`, or `failing` (0–1) into the
 * failure effect while that shows. The end of a clip is its last picture. Null: the video never
 * shows it.
 */
export function momentShown(
  timeline: Readonly<EditTimeline>,
  time: number,
  failing: number | null,
): Moment | null {
  const failure = failing === null ? null : failureClip(timeline);
  const clip = failure ?? playAt(timeline, time);
  if (clip === undefined) return null;
  const at =
    failure === null
      ? videoTimeOfBeatmap(timeline, time)!
      : failure.start + failing! * failure.duration;
  return { at: Math.min(at, clipEnd(clip, timeline.clockRate) - LAST_PICTURE_MS), clip };
}
