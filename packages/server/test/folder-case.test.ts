import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { folderContains } from '../src/inside.ts';
import { mayBeSongs } from '../src/installs/known-songs.ts';
import { defaultCaseInsensitive, foldersOverlap } from '../src/installs/folder-overlap.ts';

const win = path.win32;

describe('which file systems ignore case', () => {
  it('is Windows, and the Windows drives WSL mounts, unless the folder itself says otherwise', () => {
    expect(defaultCaseInsensitive('win32', 'C:\\Users\\me')).toBe(true);
    expect(defaultCaseInsensitive('linux', '/mnt/c/Users/me')).toBe(true);
    expect(defaultCaseInsensitive('linux', '/mnt/D')).toBe(true);
    expect(defaultCaseInsensitive('linux', '/home/me')).toBe(false);
    expect(defaultCaseInsensitive('linux', '/mnt/data/me')).toBe(false);
  });
});

describe('folders that differ only in case', () => {
  it('are the same folder where case is ignored, and two folders where it is not', () => {
    const library = 'C:\\Users\\Me\\AppData\\Library';
    const shouted = 'c:\\USERS\\me\\appdata\\LIBRARY';
    expect(folderContains(library, shouted, true, win)).toBe(true);
    expect(folderContains(shouted, library, true, win)).toBe(true);
    expect(foldersOverlap(library, shouted, true, win)).toBe(true);
    // Where case matters (the paths are compared as they are written) they are two folders.
    const posix = path.posix;
    expect(folderContains('/home/Me/Lib', '/home/me/lib', true, posix)).toBe(true);
    expect(folderContains('/home/Me/Lib', '/home/me/lib', false, posix)).toBe(false);
    expect(foldersOverlap('/home/Me/Lib', '/home/me/lib/songs', false, posix)).toBe(false);
    expect(foldersOverlap('/home/me/lib', '/home/me/lib/songs', false, posix)).toBe(true);
  });

  it('keep what is inside a folder inside it whatever the case of the path to it', () => {
    expect(folderContains('C:\\Lib', 'c:\\lib\\songs\\Set One', true, win)).toBe(true);
    expect(folderContains('c:\\LIB\\', 'C:\\lib\\songs', true, win)).toBe(true);
    expect(folderContains('C:\\Lib\\songs', 'c:\\lib', true, win)).toBe(false);
  });

  it('are not mixed up with a folder whose name only starts the same, or one on another drive', () => {
    expect(folderContains('C:\\Lib', 'C:\\Library', true, win)).toBe(false);
    expect(folderContains('C:\\Lib', 'C:\\Lib..cache', true, win)).toBe(false);
    expect(folderContains('C:\\Lib', 'C:\\Lib\\..cache', true, win)).toBe(true);
    expect(folderContains('C:\\Lib', 'D:\\Lib', true, win)).toBe(false);
    expect(foldersOverlap('C:\\Lib', 'c:\\other', true, win)).toBe(false);
  });

  it('are compared by their letters in any script, not only the ASCII ones', () => {
    expect(folderContains('C:\\Ünï\\譜面庫', 'c:\\ÜNÏ\\譜面庫\\songs', true, win)).toBe(true);
    expect(folderContains('C:\\Ünï', 'C:\\Ünï2', true, win)).toBe(false);
  });
});

describe('the folders of a library that may be the Songs of osu!', () => {
  const own = [path.resolve('/Games/Library/songs'), path.resolve('/Games/Library/skins')];
  const within = path.resolve('/games/library/SONGS/Old/Maps');
  const itself = path.resolve('/Games/Library/Songs');
  const beside = path.resolve('/Games/Library/maps');
  const known = [itself, beside, within];

  it('are told from its own, and found, in any case where case is ignored', () => {
    expect(mayBeSongs(own, known, true)).toEqual([within]);
  });

  // Node compares the paths of Windows without their case, whatever it is asked.
  it.skipIf(process.platform === 'win32')('are others where case matters', () => {
    const lower = path.join(own[0]!, 'Old');
    expect(mayBeSongs(own, [...known, lower], false)).toEqual([lower]);
  });
});
