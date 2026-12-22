import { describe, expect, it } from 'vitest';
import type { LibraryLocation, LibraryProblem } from '@ord/core';
import { canReset, libraryProblemWords } from '../src/library/library-problem.ts';

const PROBLEMS: readonly LibraryProblem[] = [
  { kind: 'missing', folder: 'E:\\Library' },
  { kind: 'damaged', file: 'C:\\app\\app-settings.json.damaged' },
  { kind: 'unreadable', file: 'C:\\app\\app-settings.json' },
];

describe('libraryProblemWords', () => {
  it.each(PROBLEMS)('names the path and says where imports go ($kind)', (problem) => {
    const words = libraryProblemWords(problem);
    expect(words.path).toBe('folder' in problem ? problem.folder : problem.file);
    expect(words.advice).toContain('imports go there');
    // Only a choice of the user helps against a damaged file.
    expect(words.retry).toBe(problem.kind !== 'damaged');
  });
});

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
  });
});
