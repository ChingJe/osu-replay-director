/**
 * What only a time line has of a horizontal picture in a vertical video: the backgrounds, the
 * storyboard and the failure effect, which no layout preset keeps, and a picture behind it all.
 */

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { isBeatmapVideoTrack } from './beatmap-video.ts';
import { backgroundsOfCards } from './card-backgrounds.ts';
import { cardClipsOf } from './card-look.ts';
import type { EditTimeline, SceneClip, VideoClip } from './edit-timeline.ts';
import { restingTransform, videoTrack } from './element-tracks.ts';
import { shapeOf } from './frame-shape.ts';
import { takenIds } from './ids.ts';
import { withoutClips } from './links.ts';
import { EDIT_LIMITS } from './limits.ts';
import { backgroundClip } from './media-clips.ts';
import { timelineStructure } from './preset-tracks.ts';
import type { LayoutPresetTracks } from './preset-tracks.ts';
import { SHRUNK_FRAME, isShrunkFrame } from './shrink-frame.ts';
import { ADDED_TEXT_TRACKS, addedTextClipId, addedTexts } from './shrink-tracks.ts';
import {
  inVerticalStyle,
  shrunkCard,
  shrunkElement,
  shrunkPicture,
  shrunkPlay,
} from './shrink-transform.ts';
import type { ShrinkContext } from './shrink-transform.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';

/** The track of the blurred picture behind a horizontal one. */
const BACKDROP_TRACK = 'vertical-backdrop';
const BACKDROP_CLIP = `${BACKDROP_TRACK}-picture`;
const BACKDROP_LOOK = Object.freeze({ dim: 0.45, blur: 40, colour: '#0c1220' });

function addBackdrop(timeline: EditTimeline): void {
  const taken = takenIds(timeline);
  if (taken.has(BACKDROP_TRACK) || taken.has(BACKDROP_CLIP)) return;
  if (timeline.video.length >= EDIT_LIMITS.videoTracks) return;
  const { videoEnd } = timelineStructure(timeline);
  if (videoEnd <= 0) return;
  timeline.video.unshift(
    videoTrack(BACKDROP_TRACK, 'Blurred background', [
      { id: BACKDROP_CLIP, ...backgroundClip(0, videoEnd, BACKDROP_LOOK) },
    ]),
  );
}

function fillsVerticalFrame(rect: Readonly<LayoutRect> | null): boolean {
  return rect !== null && sameData(rect, REFERENCE_FRAMES.vertical);
}

/** The background clips under the cards of a style made for vertical videos, which fills the frame. */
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
    for (const clip of track.clips) {
      if (clip.id === BACKDROP_CLIP) continue;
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

/**
 * The vertical `timeline` with every picture that fills the frame where a horizontal layout has it:
 * the backgrounds (but not under a card made for vertical videos), the storyboard and the beatmap's
 * video in the middle, the failure effect as a horizontal video draws it, and one blurred picture over the whole frame under them all. What the
 * user has placed otherwise stays. A time line that has all of it is unchanged.
 */
export function withHorizontalPicture(
  timeline: Readonly<EditTimeline>,
  context: ShrinkContext,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  placeWholePictures(result, context);
  addBackdrop(result);
  return result;
}

/** Whether `tracks` put the play where a horizontal picture in a vertical video has it: cut to its frame. */
export function hasHorizontalPicture(tracks: Readonly<LayoutPresetTracks>): boolean {
  const place = tracks.video.find((entry) => 'role' in entry && entry.role === 'playfield');
  const crop = place !== undefined && 'transform' in place ? place.transform?.crop : undefined;
  if (crop === undefined) return false;
  const whole = shrunkPlay(restingTransform(), REFERENCE_FRAMES.horizontal).crop;
  return crop.keys.length === 0 && sameData(crop.value, whole.value);
}

/**
 * The vertical `timeline` without what `withHorizontalPicture` and `shrunkTracks` did to it, for a
 * layout made for vertical videos: the pictures fill the frame again and the added clips go,
 * except on the tracks `keep` names, which the layout has itself.
 */
export function withoutHorizontalPicture(
  timeline: Readonly<EditTimeline>,
  playfield: Readonly<LayoutRect>,
  keep: ReadonlySet<string>,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  const failure = shrunkPlay(restingTransform(), playfield);
  const added = new Set(
    [...ADDED_TEXT_TRACKS.map((id) => [id, addedTextClipId(id)]), [BACKDROP_TRACK, BACKDROP_CLIP]]
      .filter(([track]) => !keep.has(track!))
      .map(([, clip]) => clip!),
  );
  for (const track of result.video) {
    track.clips = track.clips.filter((clip) => !added.has(clip.id));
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
  const ours = [...ADDED_TEXT_TRACKS, BACKDROP_TRACK];
  result.video = result.video.filter(
    (track) => track.clips.length > 0 || !ours.includes(track.id) || keep.has(track.id),
  );
  result.links = withoutClips(result.links, added);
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

function addTexts(timeline: EditTimeline): void {
  const { gameplay } = timelineStructure(timeline);
  if (gameplay === null) return;
  const first = timeline.video.flatMap(({ clips }) => clips).find((c) => c.kind === 'element');
  const tracks = addedTexts(first?.theme).map(({ track, clip }) =>
    videoTrack(track.id, track.name, [
      { ...clip, start: gameplay.start, duration: gameplay.end - gameplay.start },
    ]),
  );
  const taken = takenIds(timeline);
  if (tracks.some((track) => taken.has(track.id) || taken.has(addedTextClipId(track.id)))) return;
  if (timeline.video.length + tracks.length > EDIT_LIMITS.videoTracks) return;
  const place = (id: string): number => timeline.video.findIndex((track) => track.id === id);
  const at = Math.max(place(STRUCTURE_IDS.cards), place(STRUCTURE_IDS.playfield) + 1, 0);
  timeline.video.splice(at, 0, ...tracks);
}

/**
 * A horizontal `timeline` as a vertical one that shows the same picture in its middle: every clip
 * smaller, the cards in the vertical style of their group where there is one, a text above and
 * below, and a blurred picture behind. The times, the cuts, the sounds, the groups and the links
 * are the same. A vertical time line is returned as it is.
 */
export function shrunkTimeline(
  timeline: Readonly<EditTimeline>,
  context: ShrinkContext,
): Readonly<EditTimeline> {
  if (shapeOf(timeline) === 'vertical') return timeline;
  const result = copyData(timeline) as EditTimeline;
  result.shape = 'vertical';
  for (const track of result.video) track.clips = track.clips.map((c) => shrunkClip(c, context));
  addTexts(result);
  return withHorizontalPicture(result, context);
}
