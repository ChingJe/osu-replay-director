/**
 * Putting a layout preset's looks of the cards on a time line (`applyLayoutPresetScenes`), with the
 * background clip under each card set from its new style.
 */

import { copyData } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { backgroundsOfCards } from './card-backgrounds.ts';
import { orderedCardsOf } from './card-look.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { structureTracks } from './structure-tracks.ts';

/**
 * `timeline` with a layout preset's looks for each kind of card (`scenes`) put on the card clips of
 * that kind, enabled or not, in the order of the cards: the n-th card takes the n-th look and the
 * cards past the last look take the last; style, options and theme as the layout preset has them (not resolved;
 * a style this version lacks is drawn in the scene's default). Times, cuts, transforms, names and
 * the enabled state stay. The background clip under each card (see `backgroundsOfCards`) then
 * takes the dimming, blur and colour `backgroundOf` gives for the card's scene and new look: what a layout
 * preset's card style starts its background with. A card without a background clip of its own has
 * none changed. The failure effect takes the theme of the first look of the results card.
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
      card.theme = copyData(choice.theme);
      // The skin of the mod icons, as `withSceneSkinIds` made it (a name no skin has: text badges).
      if (choice.skinId === undefined) delete card.skinId;
      else card.skinId = choice.skinId;
      const twin = pictures?.clips.find((clip) => clip.id === twins.get(card.id));
      if (twin?.kind !== 'background') continue;
      const look = backgroundOf(kind, choice);
      twin.dim = look.dim;
      twin.blur = look.blur;
      twin.colour = look.colour;
    }
  }
  // The failure effect is drawn with the theme of the results card, as a new time line has it.
  const stamp = scenes.results[0]?.theme;
  if (stamp !== undefined) {
    for (const track of result.video) {
      for (const clip of track.clips) if (clip.kind === 'fail') clip.theme = copyData(stamp);
    }
  }
  return result;
}
