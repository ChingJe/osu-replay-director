/**
 * Putting a layout preset's looks of the cards on a time line (`applyLayoutPresetScenes`), with the
 * background clip under each card set from its new style.
 */

import { copyData } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { backgroundsOfCards, darkeningBackgrounds, layBehind } from './card-backgrounds.ts';
import { orderedCardsOf } from './card-look.ts';
import { comparesPlays, sidesOf, withLeftPlay } from './plays.ts';
import { leftPlayOf } from './two-plays-sides.ts';
import type { EditTimeline, VideoClip } from './edit-timeline.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { shapeOf } from './frame-shape.ts';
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
 * the scene's default). Times, cuts, transforms, names and the enabled state stay. The background
 * clip under each card (see `backgroundsOfCards`) takes the dimming, blur and colour `backgroundOf`
 * gives for the card's scene and new look. The dimming and blur the look itself says go to what
 * darkens the picture under the card (see `darkeningBackgrounds`): that clip, else the card, which
 * keeps its own when the look does not say.
 *
 * Told one clip at a time (see `PresetSceneLookOf`): a card or the background clip under a card.
 * `applyLayoutPresetScenes` puts these on the time line.
 */
export function presetScenesLookOf(
  timeline: Readonly<EditTimeline>,
  scenes: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>>,
  backgroundOf: (
    scene: SceneKind,
    choice: Readonly<SceneChoice>,
    shape: FrameShape,
  ) => Readonly<BackgroundLook>,
): PresetSceneLookOf {
  const twins = backgroundsOfCards(timeline);
  const darkening = darkeningBackgrounds(timeline);
  const work = copyData(timeline) as EditTimeline;
  /** The clips applying changes, by id, as it leaves them. */
  const changed = new Map<string, VideoClip>();
  const pictures = work.video.find((track) => track.id === structureTracks(work).background);
  for (const kind of SCENE_KINDS) {
    const looks = scenes[kind];
    // The n-th card of a kind takes the n-th look; the cards past the last look take the last.
    for (const [n, card] of orderedCardsOf(work, kind).entries()) {
      const choice = looks[Math.min(n, looks.length - 1)]!;
      const left = comparesPlays(card) ? sidesOf(card)[0] : leftPlayOf(timeline);
      card.styleId = choice.styleId;
      card.options = copyData(withLeftPlay(choice.options, left));
      card.theme = copyData(choice.theme);
      // The skin of the mod icons, as `withSceneSkinIds` made it (a name no skin has: text badges).
      if (choice.skinId === undefined) delete card.skinId;
      else card.skinId = choice.skinId;
      if (choice.hiddenMods === undefined || choice.hiddenMods.length === 0) delete card.hiddenMods;
      else card.hiddenMods = [...choice.hiddenMods];
      changed.set(card.id, card);
      const twin = pictures?.clips.find((clip) => clip.id === twins.get(card.id));
      const under = { own: twin, darkens: darkening.has(card.id), shape: shapeOf(timeline) };
      layBehind(card, under, choice.behind, () => backgroundOf(kind, choice, under.shape));
      if (twin !== undefined) changed.set(twin.id, twin);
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
  backgroundOf: (
    scene: SceneKind,
    choice: Readonly<SceneChoice>,
    shape: FrameShape,
  ) => Readonly<BackgroundLook>,
): EditTimeline {
  const lookOf = presetScenesLookOf(timeline, scenes, backgroundOf);
  const result = copyData(timeline) as EditTimeline;
  for (const track of result.video) {
    track.clips = track.clips.map((clip) => lookOf(clip) ?? clip);
  }
  return result;
}
