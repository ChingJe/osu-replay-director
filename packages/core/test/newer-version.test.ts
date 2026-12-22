import { describe, expect, it } from 'vitest';
import { isLaterVersion } from '../src/newer-version.ts';
import { STYLE_FOLDER_FORMAT, readLayoutFile } from '../src/style-folders/layout-file.ts';

describe('a version later than the one read', () => {
  it('is a greater whole number, and nothing else', () => {
    expect([3, 99].map((version) => isLaterVersion(version, 2))).toEqual([true, true]);
    for (const version of [2, 1, 2.5, '3', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isLaterVersion(version, 2), String(version)).toBe(false);
    }
  });

  it('is said of the layout.json of a style folder, as of a style', () => {
    const messages = (formatVersion: unknown) =>
      readLayoutFile({ format: STYLE_FOLDER_FORMAT, formatVersion }).problems.map(
        (problem) => problem.message,
      );
    expect(messages(2)).toContain('This layout needs a newer version of osu-replay-director');
    expect(messages(0)).toContain('must be 1');
  });
});
