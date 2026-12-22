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
import { shapeOf } from './frame-shape.ts';
import { takenIds } from './ids.ts';
import { withoutClips } from './links.ts';
import { EDIT_LIMITS } from './limits.ts';
import { backgroundClip } from './media-clips.ts';
import { timelineStructure } from './preset-tracks.ts';
import { BACKDROP_TRACK, SHRUNK_FRAME, isShrunkFrame } from './shrink-frame.ts';
import {
  ADDED_TEXT_TRACKS,
  addedTextClipId,
  addedTexts,
  isAddedText,
  seenClips,
  textsBeside,
} from './shrink-tracks.ts';
import {
  inVerticalStyle,
  shrunkCard,
  shrunkElement,
  shrunkPicture,
  shrunkPlay,
} from './shrink-transform.ts';
import type { ShrinkContext } from './shrink-transform.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';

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

function shrunkCardClip(card: Readonly<SceneClip>, context: ShrinkContext): SceneClip {
  const transform = shrunkCard(card.transform);
  const copy = inVerticalStyle(card, context.styles);
  if (copy.styleId === card.styleId) return { ...copy, transform };
  // A vertical card fills the frame, so the crop is still of the whole card.
  copy.transform.position = transform.position;
  return copy;
}

function shrunkClip(clip: Readonly<VideoClip>, context: ShrinkContext): VideoClip {
  switch (clip.kind) {
    case 'element':
      return shrunkElement(clip, context);
    case 'scene':
      return shrunkCardClip(clip, context);
    case 'playfield':
    case 'fail':
      return { ...clip, transform: shrunkPlay(clip.transform, context.playfield) };
    case 'background':
    case 'storyboard':
      return { ...clip, transform: shrunkPicture(clip.transform) };
  }
}

/** `at`, or the place over the group whose tracks are on both sides of it. */
function overGroup(tracks: readonly VideoTrack[], at: number): number {
  const group = tracks[at]?.group ?? null;
  if (at === 0 || group === null || tracks[at - 1]!.group !== group) return at;
  return tracks.findLastIndex((track) => track.group === group) + 1;
}

function addTexts(timeline: EditTimeline, context: ShrinkContext): void {
  const { gameplay } = timelineStructure(timeline);
  if (gameplay === null) return;
  const end = Math.min(gameplay.end, timelineEnd(timeline));
  if (end <= gameplay.start) return;
  const elements = timeline.video.flatMap(({ clips }) => clips).filter((c) => c.kind === 'element');
  const seen = timeline.video.flatMap(seenClips).filter((c) => c.kind === 'element');
  const tracks = addedTexts(textsBeside(seen, context), elements[0]?.theme).map(({ track, clip }) =>
    videoTrack(track.id, track.name, [
      { ...clip, start: gameplay.start, duration: end - gameplay.start },
    ]),
  );
  const taken = takenIds(timeline);
  if (tracks.some((track) => taken.has(track.id) || taken.has(addedTextClipId(track.id)))) return;
  if (timeline.video.length + tracks.length > EDIT_LIMITS.videoTracks) return;
  const place = (id: string): number => timeline.video.findIndex((track) => track.id === id);
  const at = Math.max(place(STRUCTURE_IDS.cards), place(STRUCTURE_IDS.playfield) + 1, 0);
  timeline.video.splice(overGroup(timeline.video, at), 0, ...tracks);
}

export function shrunkTimeline(
  timeline: Readonly<EditTimeline>,
  context: ShrinkContext,
): Readonly<EditTimeline> {
  if (shapeOf(timeline) === 'vertical') return timeline;
  const result = copyData(timeline) as EditTimeline;
  result.shape = 'vertical';
  for (const track of result.video) track.clips = track.clips.map((c) => shrunkClip(c, context));
  addTexts(result, context);
  return withHorizontalPicture(result, context);
}
