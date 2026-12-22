import { describe, expect, it } from 'vitest';
import type { LibraryLocation, LibraryProblem, OsuDoubt } from '@ord/core';
import { canReset, libraryProblemWords } from '../src/library/library-problem.ts';

const PROBLEMS: readonly LibraryProblem[] = [
  { kind: 'missing', folder: 'E:\\Library' },
  { kind: 'damaged', file: 'C:\\app\\app-settings.json.damaged' },
  { kind: 'unreadable', file: 'C:\\app\\app-settings.json' },
  { kind: 'osuData', folder: 'D:\\Mine\\songs' },
  { kind: 'unknownOsu', folder: 'D:\\Mine\\songs', why: 'noAnswer', open: false },
];

const INSIDE = { kind: 'insideOsu', folder: 'D:\\osu!\\Mine' } as const;

describe('libraryProblemWords', () => {
  it.each(PROBLEMS)('names the path and says where imports go ($kind)', (problem) => {
    const words = libraryProblemWords(problem);
    expect(words.path).toBe('folder' in problem ? problem.folder : problem.file);
    expect(words.advice).toContain('imports go there');
    // Only a choice of the user helps against a damaged file.
    expect(words.retry).toBe(problem.kind !== 'damaged');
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

it('says what keeps it from telling where osu! is, and what helps', () => {
  const folder = 'D:\\Mine\\songs';
  const advice = (why: OsuDoubt, open: boolean) =>
    libraryProblemWords({ kind: 'unknownOsu', folder, why, open });
  expect(advice('damaged', false).advice).toBe(
    'The settings of the osu! folders are damaged. The default library is open for now, and imports go there. Choose your osu! folders again in the settings, then try again.',
  );
  const words = (['damaged', 'unreadable', 'songs', 'noAnswer'] as const).map((why) =>
    advice(why, true),
  );
  expect(new Set(words.map((each) => each.advice)).size).toBe(4);
  for (const each of words) {
    expect(each).toMatchObject({ path: folder, retry: true });
    expect(each.lead).toContain('Nothing is saved now');
    // The chosen library is the one open.
    expect(each.advice).not.toContain('default library');
  }
});

it.each(['osuData', 'writesOsu', 'linkedOsu'] as const)(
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
    // The default library is the one open: a reset would change nothing.
    expect(canReset({ ...location, problem: INSIDE })).toBe(false);
    expect(canReset({ ...location, problem: { ...INSIDE, kind: 'writesOsu' } })).toBe(false);
    const unknown = { kind: 'unknownOsu', folder: '/library/songs', why: 'noAnswer' } as const;
    expect(canReset({ ...location, problem: { ...unknown, open: true } })).toBe(false);
  });
});
