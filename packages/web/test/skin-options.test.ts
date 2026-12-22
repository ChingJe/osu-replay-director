import { describe, expect, it } from 'vitest';
import type { SkinInfo } from '@ord/core';
import { takeAbsentSkins } from '../src/skin/absent-skins.ts';
import { skinOptionLabel, skinOptions } from '../src/skin/skin-options.ts';

const skin = (id: string, name: string, extra: Partial<SkinInfo> = {}): SkinInfo => ({
  id,
  name,
  author: 'Someone',
  builtin: false,
  ...extra,
});

const SKINS = [
  skin('builtin:clean', 'Clean', { builtin: true }),
  skin('stable:Fancy', 'Fancy', { readOnly: true }),
  skin('lazer:abc', 'Lazer Skin', { readOnly: true }),
  skin('imported:Mine', 'Mine'),
];

describe("the player's skin menu", () => {
  it('names built-in skins and the skins of the osu! folders', () => {
    expect(SKINS.map(skinOptionLabel)).toEqual([
      'Clean (built-in)',
      'Fancy (osu! stable)',
      'Lazer Skin (osu! lazer)',
      'Mine',
    ]);
  });

  it('lists every skin, and keeps the one playing when it is gone', () => {
    expect(skinOptions(SKINS, 'imported:Mine').map((option) => option.value)).toEqual([
      'builtin:clean',
      'stable:Fancy',
      'lazer:abc',
      'imported:Mine',
    ]);
    expect(skinOptions(SKINS, 'imported:Gone')[0]).toEqual({
      value: 'imported:Gone',
      label: 'Gone',
    });
  });

  it('names a chosen skin that cannot be read now as it was last listed', () => {
    const id = 'lazer:2a000000-0000-4000-8000-000000000002';
    takeAbsentSkins(new Map([[id, { state: 'away', name: 'Far', reason: 'off' }]]));
    expect(skinOptions(SKINS, id)[0]).toEqual({ value: id, label: 'Far (cannot be read now)' });
    takeAbsentSkins(new Map([[id, { state: 'here', name: 'Far' }]]));
  });
});
