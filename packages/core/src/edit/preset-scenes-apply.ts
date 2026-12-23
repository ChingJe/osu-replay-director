/**
 * Putting a layout preset's looks of the cards on a time line (`applyLayoutPresetScenes`), with the
 * background clip under each card set from its new style.
 */

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { takeBehind } from '../scenes/card-behind.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { backgroundsOfCards } from './card-backgrounds.ts';
import { orderedCardsOf } from './card-look.ts';
import type { EditTimeline, VideoClip } from './edit-timeline.ts';
import { structureTracks } from './structure-tracks.ts';

/**
 * What applying a layout preset's looks of the cards gives one clip of the time line (a copy), or
 * `null` when applying leaves it alone.
 */
export type PresetSceneLookOf = (clip: Readonly<VideoClip>) => VideoClip | null;

/**
 * What putting a layout preset's looks for each kind of card (`scenes`) on `timeline` gives its
 * clips. The card clips of each kind, enabled or not, take them in the order of the cards: the
 * n-th card takes the n-th look and the cards past the last look take the last; style, options
 * and theme as the layout preset has them (not resolved; a style this version lacks is drawn in
 * the scene's default). Times, cuts, transforms, names and the enabled state stay, and so does what
 * the card does to the picture under it when its look does not say. The background clip under each card (see `backgroundsOfCards`) then takes the dimming, blur and colour
 * `backgroundOf` gives for the card's scene and new look: what a layout preset's card style
 * starts its background with. A card without a background clip of its own has none changed. The
 * failure effect takes the theme of the first look of the results card.
 *
 * Told one clip at a time (see `PresetSceneLookOf`): a card, the background clip under a card, or
 * the failure effect. `applyLayoutPresetScenes` puts these on the time line.
 */
export function presetScenesLookOf(
  timeline: Readonly<EditTimeline>,
  scenes: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
  backgroundOf: (scene: SceneKind, choice: Readonly<SceneChoice>) => Readonly<BackgroundLook>,
): PresetSceneLookOf {
  const twins = backgroundsOfCards(timeline);
  const work = copyData(timeline) as EditTimeline;
  /** The clips applying changes, by id, as it leaves them. */
  const changed = new Map<string, VideoClip>();
  const pictures = work.video.find((track) => track.id === structureTracks(work).background);
  for (const kind of SCENE_KINDS) {
    const looks = scenes[kind];
    // The n-th card of a kind takes the n-th look; the cards past the last look take the last.
    for (const [n, card] of orderedCardsOf(work, kind).entries()) {
      const choice = looks[Math.min(n, looks.length - 1)]!;
      card.styleId = choice.styleId;
      card.options = copyData(choice.options);
      card.theme = copyData(choice.theme);
      // The skin of the mod icons, as `withSceneSkinIds` made it (a name no skin has: text badges).
      if (choice.skinId === undefined) delete card.skinId;
      else card.skinId = choice.skinId;
      if (choice.hiddenMods === undefined || choice.hiddenMods.length === 0) delete card.hiddenMods;
      else card.hiddenMods = [...choice.hiddenMods];
      takeBehind(card, choice);
      changed.set(card.id, card);
      const twin = pictures?.clips.find((clip) => clip.id === twins.get(card.id));
      if (twin?.kind !== 'background') continue;
      const look = backgroundOf(kind, choice);
      // A card darkens its own background as well: with the same on both that would be twice as dark.
      const plain = sameData([twin.dim, twin.blur], [0, 0]);
      const twice = plain
        ? card.behind !== undefined
        : sameData(card.behind, { dim: look.dim, blur: look.blur });
      twin.dim = twice ? 0 : look.dim;
      twin.blur = twice ? 0 : look.blur;
      twin.colour = look.colour;
      changed.set(twin.id, twin);
    }
  }
  // The failure effect is drawn with the theme of the results card, as a new time line has it.
  const stamp = scenes.results[0]?.theme;
  if (stamp !== undefined) {
    for (const track of work.video) {
      for (const clip of track.clips) {
        if (clip.kind !== 'fail') continue;
        clip.theme = copyData(stamp);
        changed.set(clip.id, clip);
      }
    }
  }
  return (clip) => {
    const look = changed.get(clip.id);
    return look === undefined ? null : copyData(look);
  };
}

/**
 * `timeline` with a layout preset's looks of the cards put on it: each clip takes what
 * `presetScenesLookOf` gives it.
 */
export function applyLayoutPresetScenes(
  timeline: Readonly<EditTimeline>,
  scenes: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
  backgroundOf: (scene: SceneKind, choice: Readonly<SceneChoice>) => Readonly<BackgroundLook>,
): EditTimeline {
  const lookOf = presetScenesLookOf(timeline, scenes, backgroundOf);
  const result = copyData(timeline) as EditTimeline;
  for (const track of result.video) {
    track.clips = track.clips.map((clip) => lookOf(clip) ?? clip);
  }
  return result;
}
