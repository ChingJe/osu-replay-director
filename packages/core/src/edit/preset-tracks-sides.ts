import type { EditTimeline, ElementClip, PlayfieldClip, VideoTrack } from './edit-timeline.ts';
import { otherSideOf } from './other-side.ts';
import type { DrawnBoxes } from './other-side.ts';
import type { PlayNumber } from './plays.ts';
import { savedElementClips } from './preset-tracks.ts';
import { withSkinFallback, withSkinIds } from './preset-tracks-skins.ts';
import type { SkinFallback } from './preset-tracks-skins.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTrackPlace,
  LayoutPresetTracks,
} from './preset-tracks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { leftPlayOf } from './two-plays-sides.ts';
import { shapeOf } from './frame-shape.ts';

const playfieldOf = ({ play, transform }: Readonly<LayoutPresetTrackPlace>) =>
  ({ kind: 'playfield', ...(play === undefined ? {} : { play }), transform }) as PlayfieldClip;

/** What the sides of saved `tracks` are read from: their playfields and elements, as a time line has them. */
function pictured(
  tracks: Readonly<LayoutPresetTracks>,
  { shape, others }: Readonly<EditTimeline>,
): Pick<EditTimeline, 'video' | 'shape' | 'others'> {
  const video = tracks.video.flatMap((entry): { clips: unknown[] }[] => {
    if ('clips' in entry) return [{ clips: entry.clips }];
    return entry.transform === undefined ? [] : [{ clips: [playfieldOf(entry)] }];
  });
  return {
    video: video as unknown as VideoTrack[],
    ...(shape === undefined ? {} : { shape }),
    ...(others === undefined ? {} : { others }),
  };
}

const NO_BOXES: DrawnBoxes = { element: () => undefined };

/**
 * `tracks` as they are for the plays of `timeline`. A layout preset gives places to sides, and its
 * looks and sounds to the plays: where the plays stand the other way round, each has the place its
 * side has in the layout preset.
 */
export function onSidesOf(
  timeline: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  boxes: DrawnBoxes = NO_BOXES,
  left: PlayNumber = leftPlayOf(timeline),
): Readonly<LayoutPresetTracks> {
  if (timeline.others === undefined) return tracks;
  const saved = pictured(tracks, timeline);
  if (leftPlayOf(saved) === left) return tracks;
  const otherSide = otherSideOf(saved, boxes);
  const moved = (clip: Readonly<LayoutPresetElementClip>): LayoutPresetElementClip => {
    const element = clip as unknown as ElementClip;
    return otherSide.hasSide(element) ? { ...clip, ...otherSide.of(element) } : clip;
  };
  const video = tracks.video.map((entry) => {
    if ('clips' in entry) return { ...entry, clips: entry.clips.map(moved) };
    return entry.transform === undefined
      ? entry
      : ({ ...entry, ...otherSide.of(playfieldOf(entry)) } as LayoutPresetTrackPlace);
  });
  return { ...tracks, video };
}

interface SkinsGiven {
  /** The library's id of the skin of a name; null when it has none. */
  skinIdOf(name: string): string | null;
  readonly skinFallback: Readonly<SkinFallback>;
  readonly secondSkinFallback: Readonly<SkinFallback> | undefined;
  readonly styles: StyleRegistry;
}

/**
 * `onSidesOf` for `tracks` that name their skins, as they are compared. Where a clip without a place
 * is drawn is known by the skin it is drawn in, so that is asked with what applying gives the clip.
 */
export function onSidesAsApplied(
  timeline: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  boxes: DrawnBoxes,
  { skinIdOf, skinFallback, secondSkinFallback, styles }: SkinsGiven,
): Readonly<LayoutPresetTracks> {
  const shape = shapeOf(timeline);
  const named = withSkinIds(tracks, skinIdOf, shape, styles).tracks;
  const given = withSkinFallback(named, skinFallback, shape, styles, secondSkinFallback);
  const byId = new Map(savedElementClips(given).map((clip) => [clip.id, clip]));
  const element = (clip: Readonly<ElementClip>) =>
    boxes.element((byId.get(clip.id) ?? clip) as unknown as ElementClip);
  return onSidesOf(timeline, tracks, { ...boxes, element });
}
