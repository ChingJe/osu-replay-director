import type { AudioClip, EditTimeline, OtherPlay, VideoClip } from './edit-timeline.ts';
import type { ReplayRange } from './replay.ts';

export type PlayNumber = 1 | OtherPlay;

export type PlayExtents = Readonly<Pick<EditTimeline, 'playExtent' | 'others'>>;

export function playOf(clip: Readonly<VideoClip | AudioClip>): PlayNumber {
  return ('play' in clip ? clip.play : undefined) ?? 1;
}

/** `play` as a clip or a layer names it. */
export function playField(play: PlayNumber): { play?: OtherPlay } {
  return play === 1 ? {} : { play };
}

export function extentOf(extents: PlayExtents, play: PlayNumber): Readonly<ReplayRange> {
  if (play === 1) return extents.playExtent;
  const entry = extents.others?.find((other) => other.play === play);
  if (entry === undefined) throw new RangeError(`The time line has no play ${play}`);
  return entry.playExtent;
}
