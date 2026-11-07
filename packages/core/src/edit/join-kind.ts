/**
 * Which joins two touching clips of a video track make, and which transitions fit each. A join is
 * between two gameplay clips (a play join), or involves a card (a card join): a card and a
 * gameplay clip, a failure effect and the card after it, or two different cards.
 */

import type { Transition, VideoClip } from './edit-timeline.ts';

/**
 * The kind of a join. For a card join, `card` says which side has the card: `left`/`right`, the
 * other side being a gameplay clip or a failure effect (the "play side"); `both`, two cards.
 */
export type JoinKind = { kind: 'play' } | { kind: 'card'; card: 'left' | 'right' | 'both' };

/**
 * The join that clip `left` makes with the clip `right` that starts where it ends on one track;
 * null when they make none (their `right.transitionIn` is then null).
 *
 * | left → right                      | join                    |
 * | --------------------------------- | ----------------------- |
 * | gameplay → gameplay               | play                    |
 * | card → gameplay                   | card, card on the left  |
 * | gameplay → card, failure → card   | card, card on the right |
 * | card → another kind of card       | card, both sides cards  |
 * | anything else                     | none                    |
 *
 * A card followed by the same kind of card is the halves of one card cut in two, which make no
 * join. A gameplay clip followed by a failure effect has none either (the failure effect takes
 * over from the play on its own).
 */
export function joinKind(left: Readonly<VideoClip>, right: Readonly<VideoClip>): JoinKind | null {
  if (left.kind === 'gameplay') {
    if (right.kind === 'gameplay') return { kind: 'play' };
    return right.kind === 'scene' ? { kind: 'card', card: 'right' } : null;
  }
  if (left.kind === 'fail') return right.kind === 'scene' ? { kind: 'card', card: 'right' } : null;
  if (left.kind !== 'scene') return null;
  if (right.kind === 'gameplay') return { kind: 'card', card: 'left' };
  if (right.kind === 'scene' && right.scene !== left.scene) return { kind: 'card', card: 'both' };
  return null;
}

/** Whether `transition` is one a join of kind `join` can hold (the rules `checkJoinTransition` checks). */
export function transitionFits(transition: Readonly<Transition>, join: JoinKind): boolean {
  switch (transition.kind) {
    case 'cut':
      return true;
    case 'fade':
    case 'crossfade':
      if (join.kind === 'card' && join.card !== 'both') return true;
      return transition.align === 'center' && !transition.fadeGameplaySound;
    default:
      return join.kind === 'play';
  }
}

/**
 * `transition` made to fit a join of kind `join`, keeping its kind and length where it can: the
 * alignment and the gameplay sound switch it has no use for are reset, and null is returned for a
 * kind that join cannot have (a fast-forward or time skip at a card). Returns `transition` itself
 * when it already fits.
 */
export function fitTransition(transition: Readonly<Transition>, join: JoinKind): Transition | null {
  if (transitionFits(transition, join)) return transition as Transition;
  if (transition.kind === 'fade' || transition.kind === 'crossfade') {
    return { ...transition, align: 'center', fadeGameplaySound: false };
  }
  return null;
}
