import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DirectoryListings } from '../src/directory-listings.ts';
import { sanitizeId } from '../src/ids.ts';
import { isImportablePath } from '../src/import/importer.ts';
import { isLockError } from '../src/import/move.ts';
import { buildFileIndex } from '../src/library/file-index.ts';
import { IdMap } from '../src/library/id-map.ts';
import { fileIndexKey, foldName } from '@ord/core';
import { isSafeSegment } from '../src/path-safety.ts';
import { isCaseSensitiveDir } from './helpers.ts';

let base: string;
let caseSensitive: boolean;

beforeAll(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'ord-naming-test-'));
  caseSensitive = await isCaseSensitiveDir(base);
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('sanitizeId and Windows device names', () => {
  it('appends _ to the stem of a device name, with or without an extension', () => {
    expect(sanitizeId('CON')).toBe('CON_');
    expect(sanitizeId('nul')).toBe('nul_');
    expect(sanitizeId('com1')).toBe('com1_');
    expect(sanitizeId('LPT9')).toBe('LPT9_');
    expect(sanitizeId('nul.backup')).toBe('nul_.backup');
    expect(sanitizeId('Aux.tar')).toBe('Aux_.tar');
    expect(sanitizeId('COM1 .old')).toBe('COM1 _.old');
    // Only exact device stems are reserved.
    expect(sanitizeId('CONSOLE')).toBe('CONSOLE');
    expect(sanitizeId('com10')).toBe('com10');
    expect(sanitizeId('my nul')).toBe('my nul');
  });

  it('keeps the size limits when the _ is added', () => {
    const id = sanitizeId(`nul.${'x'.repeat(200)}`)!;
    expect(id.startsWith('nul_.')).toBe(true);
    expect([...id]).toHaveLength(100);
  });

  it('always yields a safe path segment', () => {
    const inputs = [
      'CON',
      'nul.',
      ' prn .x',
      'a:b',
      'x.',
      'x ',
      '..',
      'a/../b',
      'COM¹',
      'CONIN$',
      '\u0000',
      `${'y'.repeat(99)}.`,
      'Café',
    ];
    for (const input of inputs) {
      const id = sanitizeId(input);
      if (id !== null) expect(isSafeSegment(id), `${JSON.stringify(input)} -> ${id}`).toBe(true);
    }
  });
});

describe('name folding', () => {
  const composed = 'caf\u00e9.png';
  const decomposed = 'cafe\u0301.png';

  it('treats composed and decomposed Unicode and case as the same name', () => {
    expect(foldName(decomposed)).toBe(foldName(composed));
    expect(foldName('CAFE\u0301.PNG')).toBe(composed);
    expect(fileIndexKey(`SB\\${decomposed}`)).toBe(`sb/${composed}`);
  });

  it('indexes files under the folded key, the first name in sort order winning', async (context) => {
    const dir = path.join(base, 'index');
    await mkdir(dir);
    await writeFile(path.join(dir, decomposed), '');
    if (!caseSensitive) {
      expect({ ...(await buildFileIndex(dir)) }).toEqual({ [composed]: decomposed });
      context.skip('needs a case-sensitive file system for names that differ only in case');
    }
    for (const name of ['b.PNG', 'B.png', 'b.png', 'B.PNG'])
      await writeFile(path.join(dir, name), '');
    expect({ ...(await buildFileIndex(dir)) }).toEqual({
      [composed]: decomposed,
      'b.png': 'B.PNG',
    });
  });
});

describe('IdMap', () => {
  it('treats ids that differ in case or normalisation as one, keeping the latest spelling', () => {
    const map = new IdMap<number>();
    map.set('Song', 1);
    map.set('SONG', 2);
    map.set('Cafe\u0301', 3);
    map.set('CAFÉ', 4);
    expect(map.get('song')).toBe(2);
    expect(map.entry('sOnG')).toEqual({ id: 'SONG', value: 2 });
    expect(map.entry('café')).toEqual({ id: 'CAFÉ', value: 4 });
    expect([...map]).toEqual([
      ['SONG', 2],
      ['CAFÉ', 4],
    ]);
    expect(map.has('other')).toBe(false);
    map.clear();
    expect([...map]).toEqual([]);
  });
});

describe('isImportablePath', () => {
  it('accepts only drive-letter paths on Windows', () => {
    expect(isImportablePath('C:\\Users\\me\\song.osz', 'win32')).toBe(true);
    expect(isImportablePath('d:/songs/song.osz', 'win32')).toBe(true);
    for (const rejected of [
      '\\\\host\\share\\song.osz',
      '//host/share/song.osz',
      '\\\\?\\C:\\song.osz',
      '\\\\.\\C:\\song.osz',
      '\\\\?\\UNC\\host\\share\\song.osz',
      '\\song.osz',
      'C:song.osz',
      'song.osz',
    ]) {
      expect(isImportablePath(rejected, 'win32'), rejected).toBe(false);
    }
  });

  it('accepts absolute paths elsewhere', () => {
    expect(isImportablePath('/home/me/song.osz', 'linux')).toBe(true);
    expect(isImportablePath('/Users/me/song.osz', 'darwin')).toBe(true);
    expect(isImportablePath('song.osz', 'linux')).toBe(false);
    expect(isImportablePath('C:\\song.osz', 'linux')).toBe(false);
  });
});

describe('isLockError', () => {
  const error = (code: string) => Object.assign(new Error(code), { code });

  it('treats EBUSY as a lock everywhere and EPERM/EACCES only on Windows', () => {
    expect(isLockError(error('EBUSY'), 'linux')).toBe(true);
    expect(isLockError(error('EPERM'), 'win32')).toBe(true);
    expect(isLockError(error('EACCES'), 'win32')).toBe(true);
    expect(isLockError(error('EPERM'), 'linux')).toBe(false);
    expect(isLockError(error('EACCES'), 'darwin')).toBe(false);
    expect(isLockError(error('ENOENT'), 'win32')).toBe(false);
    expect(isLockError(null, 'win32')).toBe(false);
  });
});

describe('DirectoryListings', () => {
  it('prefers the exact name and otherwise the first case variant in sort order', async (context) => {
    const dir = path.join(base, 'variants');
    await mkdir(dir);
    await writeFile(path.join(dir, 'Only.png'), '');
    const listings = new DirectoryListings();
    expect(await listings.find(dir, 'only.PNG')).toBe('Only.png');
    expect(await listings.find(dir, 'missing.png')).toBeNull();
    expect(await listings.find(path.join(dir, 'no-such-dir'), 'x')).toBeNull();
    if (!caseSensitive) context.skip('needs a case-sensitive file system');
    // Created out of order so that a listing in creation order would differ.
    for (const name of ['a.png', 'A.png', 'a.PNG', 'A.PNG'])
      await writeFile(path.join(dir, name), '');
    const fresh = new DirectoryListings();
    expect(await fresh.find(dir, 'a.Png')).toBe('A.PNG');
    expect(await fresh.find(dir, 'a.png')).toBe('a.png');
    expect(await fresh.find(dir, 'A.png')).toBe('A.png');
  });

  it('finds files added later, and renamed files after clear()', async () => {
    const dir = path.join(base, 'changes');
    await mkdir(dir);
    await writeFile(path.join(dir, 'Old.png'), '');
    const listings = new DirectoryListings();
    expect(await listings.find(dir, 'old.png')).toBe('Old.png');

    // A name missing from the cached listing triggers a fresh read.
    await writeFile(path.join(dir, 'Added.png'), '');
    expect(await listings.find(dir, 'added.png')).toBe('Added.png');

    // A cached name that changed its case stays stale until the cache is cleared.
    await rename(path.join(dir, 'Old.png'), path.join(dir, 'tmp.png'));
    await rename(path.join(dir, 'tmp.png'), path.join(dir, 'OLD.png'));
    expect(await listings.find(dir, 'old.png')).toBe('Old.png');
    listings.clear();
    expect(await listings.find(dir, 'old.png')).toBe('OLD.png');
  });

  it('keeps at most the given number of directories, dropping the least recently used', async () => {
    const dirs = ['one', 'two', 'three'].map((name) => path.join(base, 'lru', name));
    for (const dir of dirs) {
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'File.png'), '');
    }
    const listings = new DirectoryListings(2);
    await listings.find(dirs[0]!, 'file.png');
    await listings.find(dirs[1]!, 'file.png');
    await listings.find(dirs[0]!, 'file.png'); // "one" is now the most recently used
    await listings.find(dirs[2]!, 'file.png'); // drops "two"

    // Rename in every folder: only folders still cached return the old name.
    for (const dir of dirs) {
      await rename(path.join(dir, 'File.png'), path.join(dir, 'tmp.png'));
      await rename(path.join(dir, 'tmp.png'), path.join(dir, 'FILE.png'));
    }
    expect(await listings.find(dirs[0]!, 'file.png')).toBe('File.png');
    expect(await listings.find(dirs[2]!, 'file.png')).toBe('File.png');
    expect(await listings.find(dirs[1]!, 'file.png')).toBe('FILE.png');
  });
});
