/** The tile of a card's style in the picker is drawn in the shape of the style. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  SAMPLE_SCENE_DATA,
  SAMPLE_SECOND_SCENE_DATA,
} from '@ord/core';
import type { SceneData } from '@ord/core';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { scenePackOf } from '../src/scenes/create-scene-view.ts';
import { sceneStillThumb } from '../src/studio/style/scene-still-thumb.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

const seen = vi.hoisted(() => ({
  sizes: [] as { width: number; height: number }[],
  values: [] as ReadonlyMap<string, unknown>[],
}));
vi.mock('../src/render/pack/still-pack.ts', () => ({
  stillPack: () => ({
    paint: async (request: {
      size: { width: number; height: number };
      fill(scope: { values: ReadonlyMap<string, unknown> }): void;
    }) => {
      seen.sizes.push(request.size);
      const scope = { values: new Map() };
      request.fill(scope);
      seen.values.push(scope.values);
    },
  }),
}));

beforeEach(() => {
  installFakeDom();
  seen.sizes.length = 0;
  seen.values.length = 0;
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    Object.assign(create(tag), tag === 'canvas' ? { getContext: () => ({}) } : {})) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  setInstalledPacks([]);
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

  it('of two plays shows both, a made-up one where the project has none yet', () => {
    const card = STYLES.find((style) => style.type === 'results')!;
    const pack = scenePackOf(card.id)!;
    const pair = { ...card, id: 'test:results.pair' };
    setInstalledPacks([
      {
        manifest: { ...pack.manifest, id: pair.id, plays: 2 },
        needs: [],
        sha256: 'a'.repeat(64),
      },
    ]);
    const data = {
      ...SAMPLE_SCENE_DATA,
      player: { ...SAMPLE_SCENE_DATA.player, name: 'Ostrelle' },
    };
    const other = { ...data, player: { ...data.player, name: 'Marlowick' } };
    const namesIn = (...plays: [SceneData | null, SceneData | null]): unknown[] => {
      sceneStillThumb(pair, null, CLASSIC_THEME, ...plays);
      const values = seen.values.at(-1)!;
      expect(values.get('left.player.avatar')).toBeNull();
      return [values.get('left.player.name'), values.get('right.player.name')];
    };
    expect(namesIn(data, other)).toEqual(['Ostrelle', 'Marlowick']);
    expect(namesIn(data, null)).toEqual(['Ostrelle', SAMPLE_SECOND_SCENE_DATA.player.name]);
    sceneStillThumb(card, null, CLASSIC_THEME, data, other);
    expect(seen.values.at(-1)!.has('left.player.name')).toBe(false);
  });
});
