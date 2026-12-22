import { describe, expect, it } from 'vitest';
import { everyHash } from './export-run.ts';

describe('the hashes of the frames an export drew', () => {
  it('are the ones kept, when every frame has one', () => {
    expect(everyHash(['a', 'b', 'c'], 3, 'all')).toEqual(['a', 'b', 'c']);
  });

  it('are refused when a list of an earlier comparison left holes among all the frames', () => {
    const left: string[] = [];
    left[1] = 'b';
    left[3] = 'd';
    expect(() => everyHash(left, 4, 'all')).toThrow('2 of 4 frames of the export were not hashed');
    expect(() => everyHash([null, 'b'], 2, 'all')).toThrow('(0)');
  });

  it('are refused when the last frames have none', () => {
    expect(() => everyHash(['a', 'b'], 3, 'all')).toThrow('(2)');
    expect(() => everyHash([], 3, 'all')).toThrow('3 of 3');
  });

  it('may have holes where a test did not ask for a frame, and not where it did', () => {
    const some: string[] = [];
    some[2] = 'c';
    expect(everyHash(some, 4, [2])[2]).toBe('c');
    expect(() => everyHash(some, 4, [2, 3])).toThrow('(3)');
  });
});
