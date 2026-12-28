/**
 * The beatmap's own video as a clip of the time line: where it starts and how much of the file it
 * plays. The video belongs to the beatmap's clock (its `Video` event gives the beatmap time of
 * its first frame), so its place comes from the play: the clip is laid on the video time the first
 * playfield clip gives that beatmap time, and cut to the play it is under. It is an ordinary
 * video clip afterwards (on a track of its own, see `BEATMAP_VIDEO_TRACK`).
 *
 * The clip's speed is the play's clock rate (DT 1.5, HT 0.75, a custom rate), as osu! plays the
 * video with the music: the file's rest divided by the speed is the clip's length. It is an
 * ordinary clip speed afterwards, which the user may change.
 */

import { clipEnd } from './clips.ts';
import type { EditTimeline, FailClip, PlayfieldClip } from './edit-timeline.ts';
import { MIN_CLIP_MS } from './limits.ts';
import { playOf, playsOf } from './plays.ts';

/**
 * What the track the beatmap's video is put on, directly above the background's, is called when it
 * is made (and the video's element). The track is told by its `beatmapVideo` flag, not by this name, which the
 * user may change.
 */
export const BEATMAP_VIDEO_TRACK = 'Beatmap video';

/** Whether `track` is the one the beatmap's video goes on. */
export function isBeatmapVideoTrack(
  track: Readonly<{ kind: string; beatmapVideo?: true }>,
): boolean {
  return track.kind === 'video' && track.beatmapVideo === true;
}

/** Where the video's clip goes and what it plays. */
export interface BeatmapVideoSpan {
  /** Video time the clip starts at, ms. */
  start: number;
  /** Where in the file the clip starts, file ms (the part before it is cut away). */
  inPoint: number;
  /** File ms played per video ms: the play's clock rate. */
  speed: number;
  /** How long the clip lasts, video ms: the file's rest at that speed, cut to the play. */
  duration: number;
}

/**
 * The first enabled playfield clip of the time line, and the video time its play ends at with the
 * failure effect that follows it; of two plays, the later end.
 */
function firstPlay(timeline: Readonly<EditTimeline>): { play: PlayfieldClip; end: number } | null {
  const plays: PlayfieldClip[] = [];
  const fails: FailClip[] = [];
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      if (clip.kind === 'playfield') plays.push(clip);
      else if (clip.kind === 'fail') fails.push(clip);
    }
  }
  plays.sort((a, b) => a.start - b.start);
  const [play] = plays;
  if (play === undefined) return null;
  const ends = playsOf(timeline).flatMap((number) => {
    const first = plays.find((clip) => playOf(clip) === number);
    if (first === undefined) return [];
    const end = clipEnd(first, timeline.clockRate);
    const fail = fails.find((clip) => playOf(clip) === number && Math.abs(clip.start - end) < 1);
    return [fail === undefined ? end : clipEnd(fail, timeline.clockRate)];
  });
  return { play, end: Math.max(...ends) };
}

/**
 * The span of the beatmap's video on `timeline`: the file of `lengthMs` ms whose first frame is
 * at beatmap time `offsetMs`. The video is shown from where the play starts, or from where its
 * first frame falls when that is later (a video that starts after the play's start), and until the
 * end of the play (the failure effect after it included, as the background under it is). A video
 * that ends before the play starts or starts after it ends has no span (null), as has a time line
 * with no play.
 */
export function beatmapVideoSpan(
  timeline: Readonly<EditTimeline>,
  video: Readonly<{ offsetMs: number; lengthMs: number }>,
): BeatmapVideoSpan | null {
  const found = firstPlay(timeline);
  if (found === null) return null;
  const { play, end } = found;
  const rate = timeline.clockRate;
  // The video time of the video's first frame: the play's clock maps beatmap time to video time.
  const firstFrame = play.start + (video.offsetMs - play.inPoint) / rate;
  const start = Math.max(play.start, firstFrame);
  // A video that began before the play's start is cut there: its frame at that moment is the first.
  const inPoint = Math.max(0, start - firstFrame) * rate;
  const duration = Math.min((video.lengthMs - inPoint) / rate, end - start);
  if (!(duration >= MIN_CLIP_MS)) return null;
  return { start, inPoint, speed: rate, duration };
}
