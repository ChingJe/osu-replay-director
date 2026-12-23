import { describe, expect, it } from 'vitest';
import type { LibraryLocation, LibraryProblem } from '@ord/core';
import { canReset, libraryProblemWords } from '../src/library/library-problem.ts';

const PROBLEMS: readonly LibraryProblem[] = [
  { kind: 'missing', folder: 'E:\\Library' },
  { kind: 'damaged', file: 'C:\\app\\app-settings.json.damaged' },
  { kind: 'unreadable', file: 'C:\\app\\app-settings.json' },
  { kind: 'osuData', folder: 'D:\\Mine\\songs' },
  { kind: 'noAnswer', folder: 'D:\\Mine\\songs' },
  { kind: 'unconfirmed', folder: 'D:\\Mine\\songs' },
];

const INSIDE = { kind: 'insideOsu', folder: 'D:\\osu!\\Mine' } as const;

describe('libraryProblemWords', () => {
  it.each(PROBLEMS)('names the path and says where imports go ($kind)', (problem) => {
    const words = libraryProblemWords(problem);
    expect(words.path).toBe('folder' in problem ? problem.folder : problem.file);
    expect(words.advice).toContain('imports go there');
    expect(words.retry).toBe(problem.kind !== 'damaged');
  });

  it('asks for an update of the app for a file of a newer version, and offers no reset', () => {
    const file = 'C:\\app\\app-settings.json';
    const words = libraryProblemWords({ kind: 'newer', file });
    expect(words).toMatchObject({ path: file, retry: false });
    expect(words.lead).toContain('newer version of osu-replay-director');
    for (const text of [words.advice, words.settingsAdvice])
      expect(text).toContain('Update the app');
    expect(words.advice).toContain('imports go there');
  });

  it('asks to move a library out of an osu! folder, which is the one open', () => {
    const words = libraryProblemWords(INSIDE);
    expect(words).toMatchObject({ path: INSIDE.folder, retry: false });
    expect(words.advice).toContain('Move it');
    expect(words.advice).not.toContain('default library');
    expect(words.settingsAdvice).toContain('Change…');
  });
});

it('does not call the files of osu! safe while the open library writes among them', () => {
  const words = libraryProblemWords({ kind: 'writesOsu', folder: 'D:\\Mine\\songs' });
  expect(words).toMatchObject({ path: 'D:\\Mine\\songs', retry: true });
  expect(words.lead).toContain('nothing is saved in it');
  expect(words.advice).not.toContain('stay as they are');
});

it('says which folder is away, where it leads and what to do', () => {
  const words = libraryProblemWords({
    kind: 'folderAway',
    folder: 'D:\\Mine\\projects',
    place: 'E:\\Projects',
    away: ['D:\\Mine\\projects'],
  });
  expect(words).toMatchObject({ path: 'D:\\Mine\\projects', retry: true });
  expect(words.advice).toContain('E:\\Projects');
  expect(words.advice).toContain('Nothing is saved in it');
  expect(words.advice).toContain('Connect the drive, then try again');
});

it.each(['osuData', 'writesOsu', 'unconfirmed'] as const)(
  'says to copy the files before the link into osu! goes (%s)',
  (kind) => {
    const { advice } = libraryProblemWords({ kind, folder: 'D:\\Mine\\songs' });
    expect(advice).toMatch(/copy your files .* put that folder in place of the link/i);
  },
);

describe('canReset', () => {
  const location: LibraryLocation = {
    path: '/library',
    defaultPath: '/library',
    isDefault: true,
    fixed: false,
    files: 0,
    bytes: 0,
    problem: null,
  };

  it('is for a library elsewhere, and for a chosen one that could not be opened', () => {
    expect(canReset(location)).toBe(false);
    expect(canReset({ ...location, isDefault: false })).toBe(true);
    for (const problem of PROBLEMS) expect(canReset({ ...location, problem })).toBe(true);
    expect(canReset({ ...location, isDefault: false, fixed: true })).toBe(false);
    expect(canReset({ ...location, problem: INSIDE })).toBe(false);
    expect(canReset({ ...location, problem: { kind: 'newer', file: '/a.json' } })).toBe(false);
    expect(canReset({ ...location, problem: { ...INSIDE, kind: 'writesOsu' } })).toBe(false);
    const away = {
      kind: 'folderAway',
      folder: '/library/projects',
      place: '/disk',
      away: [],
    } as const;
    expect(canReset({ ...location, problem: away })).toBe(false);
  });
});

it.each(['osuData', 'writesOsu', 'insideOsu'] as const)(
  'names the Songs folder found before that %s is about',
  (kind) => {
    const about = { kind, folder: 'D:\\Mine', songs: 'E:\\Songs' };
    expect(libraryProblemWords(about).advice).toMatch(/^E:\\Songs was found before/);
    expect(libraryProblemWords({ kind, folder: 'D:\\Mine' }).advice).not.toContain('found before');
  },
);
