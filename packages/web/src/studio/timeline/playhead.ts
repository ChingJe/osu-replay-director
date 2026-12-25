/** The beatmap time of the player in the video: where the studio's playhead is, and what the player shows. */

import { clipEnd, elementClipsOf, failureClip, playfieldClipsOf, playOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip } from '@ord/core/edit';
import type { Moment, PlayMoment } from '../../render/types.ts';
import { enabledPlays } from './regions.ts';

/** The play the player plays. */
const PLAYER_PLAY = 1;

/** How long before the end of a clip its last picture is taken, ms: at the end the next clip shows. */
const LAST_PICTURE_MS = 1;

/**
 * The play that beatmap time `time` is shown in: the first of `plays` that contains it. The end of
 * a play is part of it only when no play goes on from there.
 */
function playAt(plays: readonly PlayfieldClip[], time: number): PlayfieldClip | undefined {
  return (
    plays.find((clip) => time >= clip.inPoint && time < clip.outPoint) ??
    plays.find((clip) => time === clip.outPoint)
  );
}

export function videoTimeOfBeatmap(timeline: Readonly<EditTimeline>, time: number): number | null {
  const clip = playAt(enabledPlays(timeline, PLAYER_PLAY), time);
  return clip === undefined ? null : shownAt(timeline, clip, time);
}

function shownAt(
  timeline: Readonly<EditTimeline>,
  clip: Readonly<Pick<PlayfieldClip, 'start' | 'inPoint'>>,
  time: number,
): number {
  return clip.start + (time - clip.inPoint) / timeline.clockRate;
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
): PlayMoment | null {
  const failure = failing === null ? null : failureClip(timeline, PLAYER_PLAY);
  const clip = failure ?? playAt(enabledPlays(timeline, PLAYER_PLAY), time);
  if (clip === undefined) return null;
  const at =
    failure === null
      ? videoTimeOfBeatmap(timeline, time)!
      : failure.start + failing! * failure.duration;
  return { at: Math.min(at, clipEnd(clip, timeline.clockRate) - LAST_PICTURE_MS), clip };
}

/**
 * The moment of the video at beatmap time `time` where no enabled play has it: that of the
 * disabled play that would show it. A video that shows no play at all runs on as its first play
 * clip, or else its elements, read the replay. Null: the video does not have it.
 */
export function momentWithoutPlay(timeline: Readonly<EditTimeline>, time: number): Moment | null {
  const plays = playfieldClipsOf(timeline).filter((clip) => playOf(clip) === PLAYER_PLAY);
  const clip = playAt(plays, time);
  if (clip !== undefined) {
    const end = clipEnd(clip, timeline.clockRate) - LAST_PICTURE_MS;
    return { at: Math.min(shownAt(timeline, clip, time), end), clip: null };
  }
  if (enabledPlays(timeline, PLAYER_PLAY).length > 0) return null;
  const reader = elementClipsOf(timeline).find(
    (each) => each.replay !== null && playOf(each) === PLAYER_PLAY,
  );
  const start = reader?.start ?? 0;
  const inPoint = reader?.replay?.inPoint ?? timeline.playExtent.start;
  const at = shownAt(timeline, plays[0] ?? { start, inPoint }, time);
  return { at: Math.max(0, at), clip: null };
}

/**
 * Puts the studio's playhead where the player stands: at `time` of the play, or, where the player
 * shows a failure effect or no play, at that `moment` of the video.
 */
export function placeAtPlayer(
  playhead: { fromPlayer(time: number): void; seek(ms: number): void },
  time: number,
  moment: Moment | null,
): void {
  playhead.fromPlayer(time);
  if (moment !== null && moment.clip?.kind !== 'playfield') playhead.seek(moment.at);
}
