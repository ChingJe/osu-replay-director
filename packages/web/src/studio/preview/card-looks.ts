/**
 * The looks the cards of a time line are drawn in, for the preview: one view is made for each
 * distinct look, and the preview's parts are made again only when the set of looks changes (so
 * restyling a card does, while splitting, moving or trimming cards does not).
 */

import { resolveSceneChoice } from '@ord/core';
import type { SceneChoice, SceneKind } from '@ord/core';
import { cardClipsOf, cardLookKey } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';

/**
 * The looks the card clips of `timeline` have, by the key of the look as stored (`cardLookKey`,
 * which the plan's card layers carry): the scene and the look resolved against the installed styles
 * (a style this version lacks is drawn in the scene's default).
 */
export function cardLooks(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
): Map<string, { kind: SceneKind; look: SceneChoice }> {
  const looks = new Map<string, { kind: SceneKind; look: SceneChoice }>();
  const styles = currentStyles();
  for (const card of cardClipsOf(timeline)) {
    const key = cardLookKey(card);
    if (!looks.has(key)) {
      looks.set(key, {
        kind: card.scene,
        look: resolveSceneChoice(card.scene, card, styles).choice,
      });
    }
  }
  return looks;
}

/** The keys of the distinct looks of the cards of `timeline`, sorted: what decides whether the parts are made again. */
export function cardLookKeys(timeline: Readonly<Pick<EditTimeline, 'video'>>): string[] {
  return [...new Set(cardClipsOf(timeline).map(cardLookKey))].sort();
}
