import type { StyleDefinition } from './registry.ts';

type Style = Pick<StyleDefinition, 'id' | 'plays'>;

const OF_TWO_PLAYS: readonly RegExp[] = [
  /^builtin:comparison\./u,
  /^builtin:[A-Za-z]+\.[a-z]+-pair(?:-vertical)?$/u,
];

/** A card's style says itself that it is for a video of two plays; an element's is known by its id. */
export function isForTwoPlays({ id, plays }: Style): boolean {
  return plays === 2 || OF_TWO_PLAYS.some((pattern) => pattern.test(id));
}

/**
 * The elements' styles for videos of two plays: drawn where a time line has them, and offered
 * nowhere until a video of two plays can be made in the studio.
 */
export function isUnlisted(style: Style): boolean {
  return style.plays === undefined && isForTwoPlays(style);
}
