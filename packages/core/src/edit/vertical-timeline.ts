// The time line of a horizontal video for a vertical one, before a vertical layout preset is laid on it.

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import { isBeatmapVideoTrack } from './beatmap-video.ts';
import type { EditTimeline, VideoClip } from './edit-timeline.ts';
import { restingTransform } from './element-tracks.ts';
import { isMiddlePicture } from './vertical-frame.ts';
import {
  smallerOffset,
  verticalElement,
  verticalPicture,
  verticalPlay,
} from './vertical-transform.ts';
import type { VerticalContext } from './vertical-transform.ts';

function verticalClip(
  clip: Readonly<VideoClip>,
  context: VerticalContext,
  beatmapVideo: boolean,
): VideoClip {
  switch (clip.kind) {
    case 'element': {
      const small = verticalElement(clip, context);
      if (beatmapVideo && isMiddlePicture(small.transform.rect)) {
        small.transform.rect = { ...REFERENCE_FRAMES.vertical };
      }
      return small;
    }
    // A card takes its look from the layout preset, which is laid out for the whole frame.
    case 'scene': {
      const position = smallerOffset(clip.transform.position);
      return { ...clip, transform: { ...clip.transform, position, rect: null } };
    }
    case 'playfield':
      return { ...clip, transform: verticalPlay(clip.transform, context.playfield) };
    case 'fail': {
      const small = verticalPlay(clip.transform, context.playfield);
      const rested = sameData(small, verticalPlay(restingTransform(), context.playfield));
      return rested ? clip : { ...clip, transform: small };
    }
    case 'background':
    case 'storyboard': {
      const small = verticalPicture(clip.transform);
      if (isMiddlePicture(small.rect)) small.rect = null;
      return { ...clip, transform: small };
    }
  }
}

/**
 * The horizontal `timeline` for a vertical video, for a layout preset to be laid on: each clip has
 * its place in a picture 0.5625 times as large in the middle, and what filled the horizontal frame
 * (the beatmap's picture, storyboard and video, and the failure effect) fills the vertical one.
 */
export function verticalTimeline(
  timeline: Readonly<EditTimeline>,
  context: VerticalContext,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  result.shape = 'vertical';
  for (const track of result.video) {
    const video = isBeatmapVideoTrack(track);
    track.clips = track.clips.map((clip) => verticalClip(clip, context, video));
  }
  return result;
}
