import { expect, it } from 'vitest';
import { DEFAULT_DIFFICULTY_CACHE_ENTRIES } from '../src/model/limits.ts';

it('keeps 64 difficulty results, enough for a walk through 50 beatmaps and back', () => {
  expect(DEFAULT_DIFFICULTY_CACHE_ENTRIES).toBe(64);
});
