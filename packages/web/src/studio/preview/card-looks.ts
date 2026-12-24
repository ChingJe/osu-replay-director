/** The looks the cards of a time line are drawn in, for the preview: one view is made for each distinct look. */

import { cardChangesOf, resolveSceneChoice } from '@ord/core';
import type { CardChanges, SceneChoice, SceneKind } from '@ord/core';
import { cardClipsOf, cardLookKey } from '@ord/core/edit';
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';

/** What a card is drawn from besides the play's data. */
export interface CardLook {
  readonly kind: SceneKind;
  readonly look: SceneChoice;
  /** The card's own player values, beatmap values and best scores; absent: the data's. */
  readonly own: CardChanges;
  /** The clips of the look. */
  readonly cards: SceneClip[];
}

/**
 * The looks the card clips of `timeline` have, by the key of the look as stored (`cardLookKey`,
 * which the plan's card layers carry): the scene and the look resolved against the installed styles
 * (a style this version lacks is drawn in the scene's default), and the player values and best scores the card
 * shows in place of the data's.
 */
export function cardLooks(timeline: Readonly<Pick<EditTimeline, 'video'>>): Map<string, CardLook> {
  const looks = new Map<string, CardLook>();
  const styles = currentStyles();
  for (const card of cardClipsOf(timeline)) {
    const key = cardLookKey(card);
    const known = looks.get(key);
    if (known !== undefined) known.cards.push(card);
    else {
      looks.set(key, {
        kind: card.scene,
        look: resolveSceneChoice(card.scene, card, styles).choice,
        own: cardChangesOf(card),
        cards: [card],
      });
    }
  }
  return looks;
}

/**
 * The style and theme of each failure effect of `timeline`, by clip: what the effects are made
 * from, which the preview makes again when it changes.
 */
export function failLooks(timeline: Readonly<Pick<EditTimeline, 'video'>>): unknown[] {
  return timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) =>
      clip.kind === 'fail' ? [[clip.id, clip.style, clip.theme]] : [],
    ),
  );
}
