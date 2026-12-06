/**
 * Whether a card draws the play's place on the map, from the play's scene data: the inspector greys
 * out the settings that only decide the place with it, and a card that draws none asks the
 * website for no board and has no board mark on the time line.
 *
 * A card draws a place when two drawings of it with the place worked out as none, 1, 2… differ
 * (`PlaceCheck`): one test every card style passes alike, built in or installed. The place is
 * what the check replaces in the data, so it does not need the boards the cards rank the play
 * among: the data it is made of (the play, the player, the best scores, the website's beatmap)
 * is there before any board is loaded.
 */

import { PlaceCheck, resolveStoredOptions, resolveStyle } from '@ord/core';
import type { CardPlaceJudge, SceneData } from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { paramValues } from '../render/pack/pack-params.ts';
import { scenePackOf } from './create-scene-view.ts';

const check = new PlaceCheck();

/** Whether the look of `clip` draws the place on the map (a clip that is not a card always does). */
export function drawsPlace(clip: ElementClip | SceneClip, data: SceneData | null): boolean {
  if (clip.kind !== 'scene' || data === null) return true;
  try {
    const styles = currentStyles();
    const { style, warning } = resolveStyle(styles, clip.scene, clip.styleId);
    const pack = style === null ? undefined : scenePackOf(style.id);
    if (style === null || pack === undefined) return true;
    const options = resolveStoredOptions(style, warning === null ? clip.options : {}).values;
    return check.drawsPlace({
      pack: { key: pack.sha256 ?? `builtin:${pack.manifest.id}`, manifest: pack.manifest },
      params: paramValues(pack.manifest, options, clip.theme),
      theme: clip.theme,
      data,
      own: { player: clip.player, topPlays: clip.topPlays },
    });
  } catch {
    // What cannot be worked out is not left out.
    return true;
  }
}

/**
 * The judgement of whether a card needs a board of the website, from the play's scene data `data`
 * (the boards a card asks for and the board mark on the time line follow it): a card whose look
 * draws no place needs none, nor does any card of a failed play (the play is placed nowhere, a
 * place typed for the card is its own). True for every card while the data is not there (what is
 * not known is not left out). Each card is judged from its own look, options and values only.
 */
export function cardPlaceJudge(data: SceneData | null): CardPlaceJudge {
  // Without a known player no board gives the play a place, whether or not a board is loaded
  // (the data has an online part with one, and has none without): the cards are judged as the
  // data stands without any, so that the judgement is the same before the boards are loaded
  // (when the playback starts) and after (the preview's data).
  const basis = data !== null && data.player.online === null ? { ...data, online: null } : data;
  return (card) => basis === null || (basis.play.failed == null && drawsPlace(card, basis));
}
