/**
 * How the segment editor names and shows the transitions: each kind's name, mark, colour and
 * description, and the labels of a transition as it plays (a fast-forward over a gap too short
 * for it plays as a cut, as the program builds it).
 */

import { playedTransition } from '@ord/core';
import type { Segment, Transition, TransitionKind } from '@ord/core';

export interface TransitionInfo {
  readonly name: string;
  /** A short mark for the chips and the lists. */
  readonly mark: string;
  /** The CSS colour of the kind. */
  readonly colour: string;
  readonly description: string;
}

export const TRANSITION_INFO: Readonly<Record<TransitionKind, TransitionInfo>> = {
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
    description: 'Fade out to black, then fade in.',
  },
  crossfade: {
    name: 'Crossfade',
    mark: '⇄',
    colour: 'var(--color-success)',
    description: 'Blend the end of one part into the next.',
  },
  fastForward: {
    name: 'Fast-forward',
    mark: '»',
    colour: 'var(--color-transition-ff)',
    description: 'Plays the skipped part sped up with a motion-blur look.',
  },
  card: {
    name: 'Time skip card',
    mark: '⏭',
    colour: 'var(--color-transition-card)',
    description: 'A short card over a dimmed frame.',
  },
};

/** What a transition plays and for how long, video ms (see `playedTransition`). */
export type PlayedTransition = ReturnType<typeof playedTransition>;

/** What the transition after `before` plays, as the program builds it. */
export function played(before: Segment, after: Segment, clockRate: number): PlayedTransition {
  return playedTransition(before.transition, before, after, clockRate);
}

/** Whether the gap between `before` and `after` is long enough to fast-forward through. */
export function canFastForward(before: Segment, after: Segment, clockRate: number): boolean {
  const fastForward = { ...before.transition, kind: 'fastForward' as const };
  return playedTransition(fastForward, before, after, clockRate).kind === 'fastForward';
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * The full label of `transition` as it plays (`played`): "Fade 0.6 s", "Fast-forward 16×"; a
 * crossfade shortened to fit its segments shows the length it plays for.
 */
export function transitionLabel(transition: Transition, played: PlayedTransition): string {
  switch (played.kind) {
    case 'cut':
      return transition.kind === 'fastForward' ? 'Cut (no gap to fast-forward)' : 'Cut';
    case 'fade':
      return `Fade ${seconds(transition.fadeMs)}`;
    case 'crossfade':
      return played.duration < transition.crossfadeMs
        ? `Crossfade ${seconds(played.duration)} (shortened to fit)`
        : `Crossfade ${seconds(transition.crossfadeMs)}`;
    case 'fastForward':
      return `Fast-forward ${transition.speed}×`;
    case 'card':
      return `Time skip card ${seconds(transition.cardMs)}`;
  }
}

/** The short label of a transition chip on the timeline (the length a crossfade plays for). */
export function chipLabel(transition: Transition, played: PlayedTransition): string {
  switch (played.kind) {
    case 'cut':
      return 'Cut';
    case 'fade':
      return `Fade ${(transition.fadeMs / 1000).toFixed(1)}s`;
    case 'crossfade':
      return `Crossfade ${(played.duration / 1000).toFixed(1)}s`;
    case 'fastForward':
      return `${transition.speed}×`;
    case 'card':
      return 'Card';
  }
}
