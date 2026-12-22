import path from 'node:path';
import type { TestSpecification, Vitest } from 'vitest/node';
import { describe, expect, it } from 'vitest';
import { fileTimes, longestFirst, LongestFirst } from '../test-support/longest-first.ts';

const root = path.resolve(import.meta.dirname, '..');

describe('the order of the files', () => {
  it('starts the longest of those with a time first, and leaves the others as they were', () => {
    const seconds = new Map([
      ['b', 20],
      ['d', 90],
    ]);
    expect(longestFirst(['a', 'b', 'c', 'd', 'e'], (item) => seconds.get(item))).toEqual([
      'd',
      'b',
      'a',
      'c',
      'e',
    ]);
    expect(longestFirst(['a', 'b'], () => undefined)).toEqual(['a', 'b']);
  });

  it('takes every file of a run once, a new one and one of another name too', async () => {
    const project = {
      name: '',
      config: { isolate: false, sequence: { groupOrder: 0 } },
    };
    const long = Object.keys(fileTimes()).slice(0, 2);
    const names = ['e2e/renamed-one.e2e.ts', long[1]!, 'e2e/hud.e2e.ts', long[0]!];
    const specs = names.map(
      (name) => ({ project, moduleId: path.join(root, name) }) as unknown as TestSpecification,
    );
    const sequencer = new LongestFirst({
      cache: { getTestSpecificationResult: () => undefined },
    } as unknown as Vitest);
    const sorted = await sequencer.sort(specs);
    expect(sorted.slice(0, 2)).toEqual([specs[3], specs[1]]);
    expect(new Set(sorted)).toEqual(new Set(specs));
  });

  it('is written down in seconds', () => {
    for (const [file, seconds] of Object.entries(fileTimes())) {
      expect(file).toMatch(/^e2e\/.+\.e2e\.ts$/);
      expect(seconds, file).toBeGreaterThan(0);
    }
  });
});
