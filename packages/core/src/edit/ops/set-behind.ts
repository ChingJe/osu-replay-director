/** What cards do to the picture under them (`setBehind`), each card's own. */

import { behindField, checkCardBehind } from '../../scenes/card-behind.ts';
import type { SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetBehind = Extract<TimelineEdit, { op: 'setBehind' }>;

/** Sets the fields of `patch` on the cards listed; refuses a clip that is no card. */
export function setBehind(draft: Draft, edit: SetBehind): Outcome {
  const { dim, blur } = edit.patch;
  const cards = listed(draft, edit.clips).map((id): SceneClip => {
    const { clip } = placeOf(draft, id);
    if (clip.kind !== 'scene') refuse(`${clipName(clip)} is not a card`);
    return clip;
  });
  for (const card of cards) {
    touch(draft, card.id);
    const was = card.behind ?? { dim: 0, blur: 0 };
    const next = { dim: dim ?? was.dim, blur: blur ?? was.blur };
    checkCardBehind(next, 'behind');
    delete card.behind;
    Object.assign(card, behindField(next));
  }
  const what = dim === undefined ? 'Blur' : blur === undefined ? 'Dimming' : 'Dimming and blur';
  const subject = cards.length === 1 ? clipName(cards[0]!) : `${cards.length} clips`;
  return { label: `${what} behind ${subject}` };
}
