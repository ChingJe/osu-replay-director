/**
 * In a video of two plays the half of a failed play keeps the last picture of its failure effect
 * until the pictures of both plays have ended: the plan shows that clip for longer than it lasts.
 */

import { clipEnd, TIME_EPSILON } from '../clips.ts';
import type { EditTimeline, FailClip, VideoClip, VideoTrack } from '../edit-timeline.ts';

/** When the last picture of a play or of a failure ends, video ms. */
function picturesEnd(timeline: Readonly<EditTimeline>): number {
  let end = 0;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.disabled || (clip.kind !== 'playfield' && clip.kind !== 'fail')) continue;
      end = Math.max(end, clipEnd(clip, timeline.clockRate));
    }
  }
  return end;
}

/**
 * The video tracks as the frames show them: in a time line of two plays a failure clip lasts to
 * where the pictures end, or to the next clip of its track, and its transition out is made there.
 */
export function shownTracks(timeline: Readonly<EditTimeline>): readonly VideoTrack[] {
  if (timeline.others === undefined) return timeline.video;
  const end = picturesEnd(timeline);
  return timeline.video.map((track) => {
    if (!track.clips.some((clip) => clip.kind === 'fail')) return track;
    const clips = track.clips.map((clip, index): VideoClip => {
      if (clip.kind !== 'fail') return clip;
      const until = Math.min(end, track.clips[index + 1]?.start ?? end);
      if (until <= clipEnd(clip, timeline.clockRate) + TIME_EPSILON) return clip;
      return { ...clip, duration: until - clip.start };
    });
    return { ...track, clips } as VideoTrack;
  });
}

/** How long the effect of the failure clip `shown` runs, video ms: what the clip itself lasts. */
export function effectLength(timeline: Readonly<EditTimeline>, shown: Readonly<FailClip>): number {
  for (const track of timeline.video) {
    for (const clip of track.clips) if (clip.id === shown.id) return (clip as FailClip).duration;
  }
  return shown.duration;
}
