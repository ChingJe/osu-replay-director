/**
 * Where a playback's time is in the video: the video time of beatmap time `time` in the plays of
 * the edit time line, so that the studio's playhead follows the player while it plays.
 */

import { clipEnd } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip } from '@ord/core/edit';
import { enabledPlays } from './regions.ts';

/** How long before the end of a play its last picture is taken, ms: there the frame already has what comes after it. */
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

/** The video time whose picture shows beatmap time `time`: at the end of a play, its last picture. */
export function pictureTimeOfBeatmap(
  timeline: Readonly<EditTimeline>,
  time: number,
): number | null {
  const at = videoTimeOfBeatmap(timeline, time);
  const clip = playAt(timeline, time);
  if (at === null || clip === undefined) return null;
  return Math.min(at, clipEnd(clip, timeline.clockRate) - LAST_PICTURE_MS);
}
