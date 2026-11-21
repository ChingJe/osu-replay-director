/**
 * Release versions as the project tags them (`v0.2.0`, `0.3.0-beta.1`): reading a tag and
 * ordering two versions by the rules of semantic versioning (<https://semver.org>), which the
 * update check needs to tell whether a release is newer than the running application.
 */

export interface ReleaseVersion {
  major: number;
  minor: number;
  patch: number;
  /** The dot-separated parts after the `-`; empty for a final release. */
  prerelease: readonly string[];
}

const VERSION_PATTERN =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** The version a tag or version string names, or null when it is not one. */
export function parseReleaseVersion(text: string): ReleaseVersion | null {
  const match = VERSION_PATTERN.exec(text.trim());
  if (match === null) return null;
  const [, major, minor, patch, prerelease] = match;
  const numbers = [major, minor, patch].map(Number);
  if (!numbers.every(Number.isSafeInteger)) return null;
  return {
    major: numbers[0] as number,
    minor: numbers[1] as number,
    patch: numbers[2] as number,
    prerelease: prerelease === undefined ? [] : prerelease.split('.'),
  };
}

/** `version` as text without a leading `v` or build metadata. */
export function formatReleaseVersion(version: ReleaseVersion): string {
  const core = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length === 0 ? core : `${core}-${version.prerelease.join('.')}`;
}

const isNumeric = (part: string): boolean => /^\d+$/.test(part);

/** Orders two parts of a prerelease: numbers by value and below words, words by character. */
function comparePart(a: string, b: string): number {
  const numericA = isNumeric(a);
  const numericB = isNumeric(b);
  if (numericA && numericB) return Math.sign(Number(a) - Number(b));
  if (numericA) return -1;
  if (numericB) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Negative when `a` is the older version, positive when it is the newer, 0 when they are the same. */
export function compareReleaseVersions(a: ReleaseVersion, b: ReleaseVersion): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return Math.sign(a[key] - b[key]);
  }
  // A final release is newer than any prerelease of the same numbers.
  if (a.prerelease.length === 0 || b.prerelease.length === 0) {
    return Math.sign(b.prerelease.length - a.prerelease.length);
  }
  const shared = Math.min(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < shared; i++) {
    const order = comparePart(a.prerelease[i] as string, b.prerelease[i] as string);
    if (order !== 0) return order;
  }
  return Math.sign(a.prerelease.length - b.prerelease.length);
}
