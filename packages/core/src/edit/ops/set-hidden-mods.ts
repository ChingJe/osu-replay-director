/**
 * Hiding mods on card clips (`setHiddenMods`). Every card owns its list, so an edit is made to
 * the cards named and to no other; a card whose style reads no mods of the play is left as it
 * is (its style is what offers the choice, as it does for `Mod icons`).
 */

import { HIDEABLE_MODS, withHiddenMods } from '../../scenes/hidden-mods.ts';
import { clipReadsModIcons } from '../../styles/mod-icon-reads.ts';
import type { SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';
import { shapeOf } from '../frame-shape.ts';
import { styledOwnerOf } from '../styled-owner.ts';

type SetHiddenMods = Extract<TimelineEdit, { op: 'setHiddenMods' }>;

function cardOf(draft: Draft, id: string): SceneClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'scene') refuse(`${clipName(clip)} is not a card`);
  return clip;
}

/**
 * Hides (`hidden`) or shows again the mods `mods` on the listed cards whose style reads the mods of
 * the play; the other mods of a card keep their state. Refuses when a mod cannot be hidden or
 * when no card listed reads the mods.
 */
export function setHiddenMods(draft: Draft, edit: SetHiddenMods): Outcome {
  for (const mod of edit.mods) {
    if (!(HIDEABLE_MODS as readonly string[]).includes(mod)) refuse(`${mod} cannot be hidden`);
  }
  const cards = listed(draft, edit.clips).map((id) => cardOf(draft, id));
  const reading = cards.filter((card) =>
    clipReadsModIcons(draft.ctx.styles, styledOwnerOf(card, shapeOf(draft.tl))),
  );
  const subject = (those: readonly SceneClip[]): string =>
    those.length === 1 ? clipName(those[0]!) : `${those.length} clips`;
  if (reading.length === 0) refuse(`${subject(cards)} does not draw the mods of the play`);
  for (const card of reading) {
    touch(draft, card.id);
    const next = withHiddenMods(card.hiddenMods, edit.mods, edit.hidden);
    if (next === undefined) delete card.hiddenMods;
    else card.hiddenMods = next;
  }
  return { label: `Hidden mods of ${subject(reading)}` };
}
