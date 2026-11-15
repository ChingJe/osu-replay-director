import { describe, expect, it } from 'vitest';
import { newlyUnused } from '../src/project/asset-keep.ts';
import type { UnusedAsset } from '../src/project/asset-keep.ts';

const file = (sha256: string): UnusedAsset => ({ sha256 }) as UnusedAsset;

describe('newlyUnused', () => {
  it('lists only the files that were not unused before', () => {
    const before = [file('a'), file('b')];
    const after = [file('a'), file('b'), file('c')];
    expect(newlyUnused(before, after).map((f) => f.sha256)).toEqual(['c']);
  });

  it('lists nothing when the change freed nothing', () => {
    expect(newlyUnused([file('a')], [file('a')])).toEqual([]);
    expect(newlyUnused([], [])).toEqual([]);
  });

  it('ignores files that stopped being unused', () => {
    expect(newlyUnused([file('a'), file('b')], [file('b')])).toEqual([]);
  });
});
