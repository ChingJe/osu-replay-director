import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import type { Sprite } from 'pixi.js';
import { defaultSkinIni } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { createObjectLayers, createRenderContext } from '../src/render/context.ts';
import type { ContextInit } from '../src/render/context.ts';
import { JudgementSprite } from '../src/render/views/judgement-sprite.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import { makeMap } from './play-helpers.ts';

/** Four circles of one combo, 300 px apart and 2 s apart: three pairs with follow points. */
const MAP = makeMap([
  '100,100,1000,1,8,0:0:0:0:',
  '400,100,3000,1,8,0:0:0:0:',
  '100,100,5000,1,8,0:0:0:0:',
  '400,100,7000,1,8,0:0:0:0:',
]);

function setUp() {
  const manifest: SkinManifest = {
    id: 'imported:test',
    files: { 'followpoint.png': 'followpoint.png' },
    ini: defaultSkinIni(),
  };
  const skin = createSkinResolver(manifest, null);
  const textures: SkinTextures = {
    image: () => Texture.EMPTY,
    animation: () => [Texture.EMPTY],
    frameDuration: () => 1000,
    font: () => new Map(),
    sources: [],
    bytes: 0,
    destroy: () => {},
  };
  const layers = createObjectLayers(new Container(), new Container());
  const context = createRenderContext({
    beatmap: MAP,
    skin,
    textures,
    layers,
    sliderBodies: {
      create: () => ({ mesh: new Container(), setAlpha: () => {}, destroy: () => {} }),
    },
    comboColours: [],
    sliderBorder: null,
    sliderTrackOverride: null,
    hidden: false,
    earlyFade: null,
    fadeMissedTicks: true,
    hideHit300: false,
    pixelsPerUnit: 1,
  } as unknown as ContextInit);
  return { layers, context };
}

/** The judgement sprites made for `count` objects, as the layer draws them, back to front, after the views were attached in `order`. */
function drawOrder(order: readonly number[]): number[] {
  const { layers, context } = setUp();
  const sprites = order.map(() => new JudgementSprite(context));
  const byIndex = new Map(order.map((object, i) => [object, sprites[i]!]));
  for (const object of order) byIndex.get(object)!.attach(object);
  // What the renderer does before it draws a layer: order it by `zIndex` when the layer is sortable.
  if (layers.judgements.sortableChildren) layers.judgements.sortChildren();
  const shown = (layers.judgements.children as Sprite[]).map(
    (child) =>
      [...byIndex.entries()].find(
        ([, judgement]) => (judgement as unknown as { sprite: Sprite }).sprite === child,
      )![0],
  );
  return shown;
}

describe('the judgements of overlapping objects', () => {
  it('are drawn in the same order whatever the views were given out in before', () => {
    expect(drawOrder([2, 5])).toEqual([2, 5]);
    expect(drawOrder([5, 2])).toEqual([2, 5]);
  });
});
