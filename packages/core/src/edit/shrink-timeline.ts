// What no layout preset keeps of a horizontal picture in a vertical video: the backgrounds, the
// storyboard and the failure effect, and the blurred picture behind it.

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { isBeatmapVideoTrack } from './beatmap-video.ts';
import { backgroundsOfCards } from './card-backgrounds.ts';
import { cardClipsOf } from './card-look.ts';
import type { EditTimeline, SceneClip, VideoClip, VideoTrack } from './edit-timeline.ts';
import { timelineEnd } from './clips.ts';
import { restingTransform, videoTrack } from './element-tracks.ts';
import { takenIds } from './ids.ts';
import { withoutClips } from './links.ts';
import { EDIT_LIMITS } from './limits.ts';
import { backgroundClip } from './media-clips.ts';
import { BACKDROP_TRACK, SHRUNK_FRAME, isShrunkFrame } from './shrink-frame.ts';
import { ADDED_TEXT_TRACKS, isAddedText } from './shrink-tracks.ts';
import {
  inVerticalStyle,
  shrunkCard,
  shrunkElement,
  shrunkPicture,
  shrunkPlay,
} from './shrink-transform.ts';
import type { ShrinkContext } from './shrink-transform.ts';

const BACKDROP_CLIP = `${BACKDROP_TRACK}-picture`;
const BACKDROP_LOOK = Object.freeze({ dim: 0.45, blur: 40, colour: '#0c1220' });

function addBackdrop(timeline: EditTimeline): void {
  const taken = takenIds(timeline);
  if (taken.has(BACKDROP_TRACK) || taken.has(BACKDROP_CLIP)) return;
  if (timeline.video.length >= EDIT_LIMITS.videoTracks) return;
  const end = timelineEnd(timeline);
  if (end <= 0) return;
  timeline.video.unshift(
    videoTrack(BACKDROP_TRACK, 'Blurred background', [
      { id: BACKDROP_CLIP, ...backgroundClip(0, end, BACKDROP_LOOK) },
    ]),
  );
}

const ADDED_TRACKS: readonly string[] = [...ADDED_TEXT_TRACKS, BACKDROP_TRACK];

// The second part of a cut clip has another id, so what was added is told by its track.
function addedClips({ id, clips }: Readonly<VideoTrack>): string[] {
  const added = (clip: Readonly<VideoClip>): boolean =>
    id === BACKDROP_TRACK ? clip.kind === 'background' : isAddedText(id, clip);
  return clips.filter(added).map((clip) => clip.id);
}

function fillsVerticalFrame(rect: Readonly<LayoutRect> | null): boolean {
  return rect !== null && sameData(rect, REFERENCE_FRAMES.vertical);
}

function backgroundsOfVerticalCards(
  timeline: Readonly<EditTimeline>,
  styles: StyleRegistry,
): Set<string> {
  const under = backgroundsOfCards(timeline);
  return new Set(
    cardClipsOf(timeline).flatMap((card) => {
      const background = under.get(card.id);
      const vertical = styles.get(card.styleId)?.orientation === 'vertical';
      return vertical && background !== undefined ? [background] : [];
    }),
  );
}

function placeWholePictures(timeline: EditTimeline, { playfield, styles }: ShrinkContext): void {
  const full = backgroundsOfVerticalCards(timeline, styles);
  for (const track of timeline.video) {
    if (track.id === BACKDROP_TRACK) continue;
    for (const clip of track.clips) {
      const { transform } = clip;
      if (full.has(clip.id)) {
        if (isShrunkFrame(transform.rect)) transform.rect = null;
      } else if (clip.kind === 'background' || clip.kind === 'storyboard') {
        transform.rect ??= { ...SHRUNK_FRAME };
      } else if (clip.kind === 'fail') {
        if (sameData(transform, restingTransform())) {
          clip.transform = shrunkPlay(transform, playfield);
        }
      } else if (isBeatmapVideoTrack(track) && fillsVerticalFrame(transform.rect)) {
        transform.rect = { ...SHRUNK_FRAME };
      }
    }
  }
}

export function withHorizontalPicture(
  timeline: Readonly<EditTimeline>,
  context: ShrinkContext,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  placeWholePictures(result, context);
  addBackdrop(result);
  return result;
}

export function withoutAdded(
  timeline: Readonly<EditTimeline>,
  keep: ReadonlySet<string>,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  const added = new Set(
    result.video.filter(({ id }) => !keep.has(id)).flatMap((track) => addedClips(track)),
  );
  for (const track of result.video) track.clips = track.clips.filter(({ id }) => !added.has(id));
  result.video = result.video.filter(
    ({ id, clips }) => clips.length > 0 || !ADDED_TRACKS.includes(id) || keep.has(id),
  );
  result.links = withoutClips(result.links, added);
  return result;
}

export function withoutHorizontalPicture(
  timeline: Readonly<EditTimeline>,
  playfield: Readonly<LayoutRect>,
  keep: ReadonlySet<string>,
): EditTimeline {
  const result = withoutAdded(timeline, keep);
  const failure = shrunkPlay(restingTransform(), playfield);
  for (const track of result.video) {
    for (const clip of track.clips) {
      const { transform } = clip;
      if (clip.kind === 'background' || clip.kind === 'storyboard') {
        if (isShrunkFrame(transform.rect)) transform.rect = null;
      } else if (clip.kind === 'fail') {
        if (sameData(transform, failure)) clip.transform = restingTransform();
      } else if (isBeatmapVideoTrack(track) && isShrunkFrame(transform.rect)) {
        transform.rect = { ...REFERENCE_FRAMES.vertical };
      }
    }
  }
  return result;
}

function verticalCardClip(card: Readonly<SceneClip>, context: ShrinkContext): SceneClip {
  const copy = inVerticalStyle(card, context.styles);
  copy.transform.position = shrunkCard(card.transform).position;
  // One with no vertical style takes that of the layout preset, which is laid out for the whole frame.
  if (copy.styleId === card.styleId) copy.transform.rect = null;
  return copy;
}

function verticalClip(
  clip: Readonly<VideoClip>,
  context: ShrinkContext,
  beatmapVideo: boolean,
): VideoClip {
  switch (clip.kind) {
    case 'element': {
      const small = shrunkElement(clip, context);
      if (beatmapVideo && isShrunkFrame(small.transform.rect)) {
        small.transform.rect = { ...REFERENCE_FRAMES.vertical };
      }
      return small;
    }
    case 'scene':
      return verticalCardClip(clip, context);
    case 'playfield':
      return { ...clip, transform: shrunkPlay(clip.transform, context.playfield) };
    case 'fail': {
      const small = shrunkPlay(clip.transform, context.playfield);
      const rested = sameData(small, shrunkPlay(restingTransform(), context.playfield));
      return rested ? clip : { ...clip, transform: small };
    }
    case 'background':
    case 'storyboard': {
      const small = shrunkPicture(clip.transform);
      if (isShrunkFrame(small.rect)) small.rect = null;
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
  context: ShrinkContext,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  result.shape = 'vertical';
  for (const track of result.video) {
    const video = isBeatmapVideoTrack(track);
    track.clips = track.clips.map((clip) => verticalClip(clip, context, video));
  }
  return result;
}
