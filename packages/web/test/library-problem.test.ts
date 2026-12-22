import { describe, expect, it } from 'vitest';
import type { LibraryProblem } from '@ord/core';
import { libraryProblemWords } from '../src/library/library-problem.ts';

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
