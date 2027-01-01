/** In a video of two plays the plan shows some clips longer than they are stored to last. */

import { clipEnd, TIME_EPSILON } from '../clips.ts';
import type { EditTimeline, FailClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { readsAPlay } from '../plays.ts';

interface Span {
  readonly start: number;
  readonly end: number;
}

/** When the pictures of the plays and of their failures are on, in the order they start, video ms. */
function picturesOf(timeline: Readonly<EditTimeline>, kind: 'playfield' | 'fail'): Span[] {
  return timeline.video
    .filter((track) => !track.disabled)
    .flatMap((track) =>
      (track.clips as readonly VideoClip[])
        .filter((clip) => !clip.disabled && clip.kind === kind)
        .map((clip) => ({ start: clip.start, end: clipEnd(clip, timeline.clockRate) })),
    )
    .toSorted((a, b) => a.start - b.start);
}

/** The first time from `from` on at which none of `spans` is on. */
function goneAt(spans: readonly Span[], from: number): number {
  let gone = from;
  for (const { start, end } of spans) {
    if (start > gone + TIME_EPSILON) break;
    gone = Math.max(gone, end);
  }
  return gone;
}

// Never stored: once the second replay is changed to one that passes, clips saved longer would keep
// the video going after its plays.
export function shownTracks(timeline: Readonly<EditTimeline>): readonly VideoTrack[] {
  if (timeline.others === undefined) return timeline.video;
  const plays = picturesOf(timeline, 'playfield');
  const pictures = [...plays, ...picturesOf(timeline, 'fail')].toSorted(
    (a, b) => a.start - b.start,
  );
  const withLastPlay = (end: number): boolean =>
    plays.some((play) => Math.abs(play.end - end) <= TIME_EPSILON) &&
    !plays.some((play) => play.start <= end && play.end > end + TIME_EPSILON);
  return timeline.video.map((track) => {
    const clips = track.clips.map((clip: VideoClip, index): VideoClip => {
      if (track.disabled || clip.disabled) return clip;
      const end = clipEnd(clip, timeline.clockRate);
      const held =
        clip.kind === 'fail' || (clip.kind === 'element' && readsAPlay(clip) && withLastPlay(end));
      if (!held) return clip;
      const next = (track.clips as readonly VideoClip[])
        .slice(index + 1)
        .find((other) => !other.disabled);
      const until = Math.min(goneAt(pictures, end), next?.start ?? Number.POSITIVE_INFINITY);
      return until <= end + TIME_EPSILON ? clip : { ...clip, duration: until - clip.start };
    });
    return { ...track, clips } as VideoTrack;
  });
}

/** The last video time at which `clip` is on the picture: its end, or later where it is held. */
export function shownEnd(timeline: Readonly<EditTimeline>, clip: Readonly<VideoClip>): number {
  const clips = shownTracks(timeline).flatMap((track): readonly VideoClip[] => track.clips);
  return clipEnd(clips.find(({ id }) => id === clip.id) ?? clip, timeline.clockRate);
}

/** How long the effect of the failure clip `shown` runs, video ms: what the clip itself lasts. */
export function effectLength(timeline: Readonly<EditTimeline>, shown: Readonly<FailClip>): number {
  for (const track of timeline.video) {
    for (const clip of track.clips) if (clip.id === shown.id) return (clip as FailClip).duration;
  }
  return shown.duration;
}
