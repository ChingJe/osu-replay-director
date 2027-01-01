// The styles for videos of two plays: drawn where a time line has them, and offered nowhere until a
// video of two plays can be made in the studio.

const OF_TWO_PLAYS: readonly RegExp[] = [
  /^builtin:comparison\./u,
  /^builtin:[A-Za-z]+\.[a-z]+-pair(?:-vertical)?$/u,
];

export function isForTwoPlays(styleId: string): boolean {
  return OF_TWO_PLAYS.some((pattern) => pattern.test(styleId));
}

/** Today every style for two plays, and no other. */
export function isUnlisted(styleId: string): boolean {
  return isForTwoPlays(styleId);
}
