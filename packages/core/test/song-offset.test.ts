import { expect, it } from 'vitest';
import { songOffsetOf } from '../src/index.ts';

it('takes whole milliseconds up to a second either way, and nothing else, for an offset', () => {
  for (const offset of [60, -10, 1000, -1000]) expect(songOffsetOf(offset)).toBe(offset);
  const unusable = [1001, -1001, 0.5, NaN, Infinity, '24', null, undefined, [24], { ms: 24 }];
  for (const value of unusable) expect(songOffsetOf(value), String(value)).toBe(0);
});
