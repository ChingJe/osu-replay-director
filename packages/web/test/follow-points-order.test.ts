import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import type { Sprite } from 'pixi.js';
import { defaultSkinIni } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { createObjectLayers, createRenderContext } from '../src/render/context.ts';
import type { ContextInit } from '../src/render/context.ts';
import { ObjectViews } from '../src/render/object-views.ts';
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
  const views = new ObjectViews(context, MAP.hitObjects, {
    preempt: context.preempt,
    fadeIn: context.fadeIn,
    stays: 200,
  });
  return { layers, views };
}

/** The pairs' points as the layer draws them, back to front, by the index of the pair (the object it leads from). */
function drawOrder(history: readonly number[]): number[] {
  const { layers, views } = setUp();
  for (const time of history) {
    views.syncFollowPoints(time);
  }
  // What the renderer does before it draws a layer: order it by `zIndex` when the layer is sortable.
  if (layers.followPoints.sortableChildren) layers.followPoints.sortChildren();
  // Which pair a sprite is of: the second pair leads from right to left (turned half way round), the third the other way.
  const pairs = (layers.followPoints.children as Sprite[]).map((sprite) =>
    sprite.rotation > 1 ? 1 : 2,
  );
  return pairs;
}

describe('the follow points of overlapping pairs', () => {
  it('are drawn in the same order whatever the views were given out in before', () => {
    // At 4700 ms the pairs from the second and the third object are both on show. Coming from
    // 4000 ms the second pair's view was given out first, coming back from 5600 ms the third's was.
    const forward = drawOrder([4000, 4700]);
    const backward = drawOrder([5600, 4700]);
    // Every sprite in order: the second pair's all behind the third pair's, both pairs on show.
    expect(forward).toContain(1);
    expect(forward).toContain(2);
    expect(forward).toEqual([...forward].sort((a, b) => a - b));
    expect(backward).toEqual(forward);
  });
});
