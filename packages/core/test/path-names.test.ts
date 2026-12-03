import { describe, expect, it } from 'vitest';

import { pathsToFileNames } from '../src/file-names.ts';

describe('pathsToFileNames', () => {
  it('cuts a Windows path, with spaces in its folders, to the file name', () => {
    expect(
      pathsToFileNames(String.raw`ENOENT: no such file D:\Data\My Files\Maps\1 a\map.osu`),
    ).toBe('ENOENT: no such file map.osu');
    expect(
      pathsToFileNames(String.raw`Could not open "D:/Skins/Blue Skin/skin.ini" (code 3)`),
    ).toBe('Could not open "skin.ini" (code 3)');
  });

  it('cuts a POSIX path and a network share', () => {
    expect(
      pathsToFileNames('EACCES: permission denied, open /srv/data/my files/app/x.json'),
    ).toBe('EACCES: permission denied, open x.json');
    expect(pathsToFileNames(String.raw`failed: \\nas\share\replays\a.osr.`)).toBe('failed: a.osr.');
  });

  it('says "a folder" for a path that ends at a folder, and handles quoted paths', () => {
    expect(pathsToFileNames('cannot create /var/tmp/ord/')).toBe('cannot create a folder');
    expect(pathsToFileNames(`copy "/a/b/one.txt" to '/c/d/two.txt'`)).toBe(
      `copy "one.txt" to 'two.txt'`,
    );
  });

  it('leaves messages, fractions, web addresses and relative names alone', () => {
    const texts = [
      'Rendering 12 / 400',
      'frames 10/20 and/or more',
      'see https://example.com/guide/export for details',
      'The built-in encoder produced nothing for 10 seconds.',
      'file sub/dir/name.png is missing',
      'C: is not a drive here',
    ];
    for (const text of texts) expect(pathsToFileNames(text)).toBe(text);
  });
});
