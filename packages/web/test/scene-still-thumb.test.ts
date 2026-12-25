/** The tile of a card's style in the picker is drawn in the shape of the style. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME } from '@ord/core';
import { scenePackOf } from '../src/scenes/create-scene-view.ts';
import { sceneStillThumb } from '../src/studio/style/scene-still-thumb.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

const seen = vi.hoisted(() => ({ sizes: [] as { width: number; height: number }[] }));
vi.mock('../src/render/pack/still-pack.ts', () => ({
  stillPack: () => ({
    paint: async (request: { size: { width: number; height: number } }) => {
      seen.sizes.push(request.size);
    },
  }),
}));

beforeEach(() => {
  installFakeDom();
  seen.sizes.length = 0;
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    Object.assign(create(tag), tag === 'canvas' ? { getContext: () => ({}) } : {})) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const CARDS = ['playerCard', 'beatmapCard', 'results'] as const;
const STYLES = CARDS.flatMap((kind) => BUILTIN_STYLES.stylesOf(kind)).filter(
  (style) => scenePackOf(style.id) !== undefined,
);

describe('the tile of a card style', () => {
  it.each([
    ['vertical', 180, 320, true],
    ['horizontal', 320, 180, false],
  ] as const)('of a %s card is %s × %s pixels', (shape, width, height, tall) => {
    const styles = STYLES.filter((style) => (style.orientation ?? 'horizontal') === shape);
    expect(styles.length).toBeGreaterThanOrEqual(7);
    for (const style of styles) {
      seen.sizes.length = 0;
      const tile = sceneStillThumb(style, null, CLASSIC_THEME, null) as unknown as FakeElement;
      const canvas = tile.querySelector('canvas')!;
      expect([canvas.getAttribute('width'), canvas.getAttribute('height')], style.id).toEqual([
        String(width),
        String(height),
      ]);
      expect(seen.sizes, style.id).toEqual([{ width, height }]);
      expect(tile.classList.contains('studio-scene-thumb--tall'), style.id).toBe(tall);
    }
  });
});
