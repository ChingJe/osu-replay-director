// The styles for videos of two plays: drawn where a time line has them, and offered nowhere until a
// video of two plays can be made in the studio.

const UNLISTED: readonly RegExp[] = [
  /^builtin:comparison\./u,
  /^builtin:[A-Za-z]+\.[a-z]+-pair(?:-vertical)?$/u,
];

export function isUnlisted(styleId: string): boolean {
  return UNLISTED.some((pattern) => pattern.test(styleId));
}
