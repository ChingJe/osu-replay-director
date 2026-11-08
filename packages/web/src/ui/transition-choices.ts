/**
 * What the Inspector and the settings let a transition at a card be set to, in one place: the
 * kinds that can be chosen, the two places the window can lie, and the transition a change of kind
 * makes (it keeps the length, alignment and game sound where the join has a use for them), and
 * how each kind is named, marked and coloured wherever it is shown.
 */

import type { JoinKind, Transition, TransitionAlign } from '@ord/core/edit';

export interface TransitionInfo {
  readonly name: string;
  /** A short mark for the labels and lists. */
  readonly mark: string;
  /** The CSS colour of the kind. */
  readonly colour: string;
  readonly description: string;
}

export const TRANSITION_INFO: Readonly<Record<Transition['kind'], TransitionInfo>> = {
  cut: {
    name: 'Cut',
    mark: '✂',
    colour: 'var(--color-text-3)',
    description: 'Jump straight to the next part.',
  },
  fade: {
    name: 'Fade through black',
    mark: '■',
    colour: 'var(--color-transition-fade)',
    description: 'Fade out to black, then fade in; it uses the time on both sides of the cut.',
  },
  crossfade: {
    name: 'Crossfade',
    mark: '⇄',
    colour: 'var(--color-success)',
    description: 'Blend the end of one part into the next, across the cut.',
  },
  fastForward: {
    name: 'Fast-forward',
    mark: '»',
    colour: 'var(--color-transition-ff)',
    description: 'Plays the skipped part sped up with a motion-blur look.',
  },
  timeJump: {
    name: 'Time skip card',
    mark: '⏭',
    colour: 'var(--color-transition-card)',
    description: 'A short card over a dimmed frame.',
  },
};

/** The kinds a join between plays can have. */
export const PLAY_KINDS: readonly Transition['kind'][] = [
  'cut',
  'fade',
  'crossfade',
  'fastForward',
  'timeJump',
];

/** The kinds a join with a card can have: no fast-forward or time skip, which need two plays. */
export const CARD_KINDS: readonly Transition['kind'][] = ['cut', 'fade', 'crossfade'];

/** The choices of a kind menu for `kinds`, by the names the time line uses. */
export function kindOptions<K extends Transition['kind']>(
  kinds: readonly K[],
): { value: K; label: string }[] {
  return kinds.map((value) => ({ value, label: TRANSITION_INFO[value].name }));
}

/** Where the window of a transition at a card and a play lies. */
export const ALIGN_OPTIONS: readonly { value: TransitionAlign; label: string }[] = [
  { value: 'card', label: 'Card side' },
  { value: 'center', label: 'Centered on the cut' },
];

/**
 * Whether a join has a card on one side only (a card and a play): the only join whose window can
 * lie on the card's side, and whose gameplay sound can fade with the play's picture.
 */
export function hasCardSide(join: JoinKind): join is { kind: 'card'; card: 'left' | 'right' } {
  return join.kind === 'card' && join.card !== 'both';
}

/**
 * The transition of `kind` for a join of kind `join`, with the length, alignment and game sound of
 * `from` where it has them (the defaults otherwise; a cut becomes `fallback` at a card).
 */
export function transitionOfKind(
  kind: Transition['kind'],
  from: Transition,
  join: JoinKind,
  fallback: Transition,
): Transition {
  const base = from.kind === 'cut' && join.kind === 'card' ? fallback : from;
  const duration =
    'durationMs' in base
      ? base.durationMs
      : kind === 'timeJump'
        ? 1500
        : kind === 'fade'
          ? 600
          : 800;
  switch (kind) {
    case 'cut':
      return { kind };
    case 'fastForward':
      return { kind, speed: from.kind === 'fastForward' ? from.speed : 16 };
    case 'timeJump':
      return { kind, durationMs: duration };
    default: {
      // Alignment and game sound only mean something at a join of a card and a play.
      const cardSide = hasCardSide(join);
      const keeps = cardSide && 'align' in base;
      return {
        kind,
        durationMs: duration,
        align: keeps ? base.align : cardSide ? 'card' : 'center',
        fadeGameplaySound: keeps ? base.fadeGameplaySound : false,
      };
    }
  }
}
