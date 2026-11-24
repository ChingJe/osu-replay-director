/**
 * The background clip under each card: a new time line has one under each scene, so a layout
 * preset's card styles can start them with their dimming and blur (`applyLayoutPresetScenes`).
 */

import { copyData } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { orderedCardsOf } from './card-look.ts';
import type { SceneChoice } from '../scenes/scene-styles.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { structureTracks } from './structure-tracks.ts';

/**
 * The background clip under each card of `timeline`, by the card's id: the one on the background
 * track that starts and ends with the card. A card without one is not in the map.
 */
export function backgroundsOfCards(timeline: Readonly<EditTimeline>): Map<string, string> {
  const structure = structureTracks(timeline);
  const pictures = timeline.video.find((track) => track.id === structure.background);
  const found = new Map<string, string>();
  if (pictures === undefined) return found;
  for (const track of timeline.video) {
    for (const card of track.clips) {
      if (card.kind !== 'scene') continue;
      const end = clipEnd(card, timeline.clockRate);
      const twin = pictures.clips.find(
        (clip) =>
          clip.kind === 'background' &&
          Math.abs(clip.start - card.start) <= TIME_EPSILON &&
          Math.abs(clipEnd(clip, timeline.clockRate) - end) <= TIME_EPSILON,
      );
      if (twin !== undefined) found.set(card.id, twin.id);
    }
  }
  return found;
}

/**
 * `timeline` with a layout preset's looks for each kind of card (`scenes`) put on the card clips of
 * that kind, enabled or not, in the order of the cards: the n-th card takes the n-th look and the
 * cards past the last look take the last; style and options as the layout preset has them (not resolved;
 * a style this version lacks is drawn in the scene's default). Times, cuts, transforms, names and
 * the enabled state stay. The background clip under each card (see `backgroundsOfCards`) then
 * takes the dimming, blur and colour `backgroundOf` gives for the card's scene and new look: what a layout
 * preset's card style starts its background with. A card without a background clip of its own has
 * none changed.
 */
export function applyLayoutPresetScenes(
  timeline: Readonly<EditTimeline>,
  scenes: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
  backgroundOf: (scene: SceneKind, choice: Readonly<SceneChoice>) => Readonly<BackgroundLook>,
): EditTimeline {
  const twins = backgroundsOfCards(timeline);
  const result = copyData(timeline) as EditTimeline;
  const pictures = result.video.find((track) => track.id === structureTracks(result).background);
  for (const kind of SCENE_KINDS) {
    const looks = scenes[kind];
    // The n-th card of a kind takes the n-th look; the cards past the last look take the last.
    for (const [n, card] of orderedCardsOf(result, kind).entries()) {
      const choice = looks[Math.min(n, looks.length - 1)]!;
      card.styleId = choice.styleId;
      card.options = copyData(choice.options);
      const twin = pictures?.clips.find((clip) => clip.id === twins.get(card.id));
      if (twin?.kind !== 'background') continue;
      const look = backgroundOf(kind, choice);
      twin.dim = look.dim;
      twin.blur = look.blur;
      twin.colour = look.colour;
    }
  }
  return result;
}
