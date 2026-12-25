/** What the style tiles of the thumbnail are drawn again for. */
import { expect, it, vi } from 'vitest';
import { newThumbnailDesign } from '@ord/core';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';

const icons = vi.hoisted(() => ({ mark: vi.fn(() => 0) }));
vi.mock('../src/render/media/mod-icon-store.ts', () => ({ windowModIcons: () => icons }));

const { styleTilesKey } = await import('../src/thumbnail/style-thumb.ts');

const design = newThumbnailDesign();
const SCENE: ThumbnailScene = {
  design,
  data: {
    values: { player: 'Ann' },
    mods: [],
    status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
  } as unknown as ThumbnailScene['data'],
  pictures: { background: null, avatar: null, assets: new Map() },
};
const withDesign = (change: Partial<ThumbnailScene['design']>): ThumbnailScene => ({
  ...SCENE,
  design: { ...design, ...change },
});
const withData = (change: object): ThumbnailScene => ({
  ...SCENE,
  data: { ...SCENE.data, ...change },
});

it('stays the same for the same thumbnail, and for a change of the layers alone', () => {
  const key = styleTilesKey(SCENE, 1, 1);
  expect(styleTilesKey(structuredClone(SCENE), 1, 1)).toBe(key);
  expect(styleTilesKey(withDesign({ layers: [] }), 1, 1)).toBe(key);
});

it.each<[string, ThumbnailScene]>([
  ['the style', withDesign({ styleId: 'other' })],
  ['the options', withDesign({ options: { size: 2 } })],
  ['the theme', withDesign({ theme: { ...design.theme, accent: '#123456' } })],
  ['the player', withDesign({ player: { country: 'JP' } })],
  ['the skin of the mod icons', withDesign({ skinId: 'skin' })],
  ['the values', withData({ values: { player: 'Twin' } })],
  ['the mods', withData({ mods: [{ acronym: 'HD' }] })],
  ['the status', withData({ status: { rank: 1 } })],
])('changes with %s', (_part, scene) => {
  expect(styleTilesKey(scene, 1, 1)).not.toBe(styleTilesKey(SCENE, 1, 1));
});

it('changes with what was read, the style links and the icons of the skin', () => {
  const key = styleTilesKey(SCENE, 1, 1);
  expect(styleTilesKey(SCENE, 2, 1)).not.toBe(key);
  expect(styleTilesKey(SCENE, 1, 2)).not.toBe(key);
  icons.mark.mockReturnValue(1);
  expect(styleTilesKey(SCENE, 1, 1)).not.toBe(key);
});
