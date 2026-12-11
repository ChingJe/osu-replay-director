import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import type { Sprite } from 'pixi.js';
import { createObjectPlayState } from '../src/render/types.ts';
import { defaultSkinIni } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { createObjectLayers, createRenderContext } from '../src/render/context.ts';
import type { ContextInit } from '../src/render/context.ts';
import { ObjectViews } from '../src/render/object-views.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import { makeMap } from './play-helpers.ts';

/** Two circles, a short slider and a spinner close in time, all on show at once. */
const MAP = makeMap([
  '300,300,4950,1,8,0:0:0:0:',
  '100,100,5000,1,8,0:0:0:0:',
  '200,200,5100,2,0,L|260:200,1,60,2|8,0:0|0:0,0:0:0:0:',
  '256,192,5200,12,4,5600,0:0:0:0:',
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

/** The `zIndex` of the judgement sprites on show, back to front, after the views were given out in `order` (object indexes). */
function drawn(judgedAt: readonly number[], order: readonly number[]): number[] {
  const { layers, views } = setUp();
  const states = judgedAt.map((time) => ({
    ...createObjectPlayState(),
    result: 300 as const,
    judgedTime: time,
    headResult: 300 as const,
    headJudgedTime: time,
  }));
  // Views are given out by `sync`, which goes up the objects; hand them out in `order` by
  // showing one object's window first (the time each is on show is wide enough to do so).
  for (const index of order) views.sync(5000 + index * 100);
  views.sync(5300);
  views.update(5600, states, () => 0);
  if (layers.judgements.sortableChildren) layers.judgements.sortChildren();
  return (layers.judgements.children as Sprite[])
    .filter((sprite) => sprite.visible)
    .map((sprite) => Math.round(sprite.zIndex * 1e7) / 1e7);
}

describe('the judgements of overlapping objects', () => {
  it('are drawn later-judged on top, then by object index, whatever order the views were given out in', () => {
    // Object 0 is judged last, objects 1 to 3 at the same time.
    const judgedAt = [5560, 5540, 5540, 5540];
    const expected = [5540 + 1e-7, 5540 + 2e-7, 5540 + 3e-7, 5560];
    for (const order of [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
    ]) {
      const shown = drawn(judgedAt, order);
      // The slider's head may add a sprite of its own, with the slider's value.
      expect([...new Set(shown)]).toEqual(expected.map((v) => Math.round(v * 1e7) / 1e7));
      expect(shown).toEqual([...shown].sort((a, b) => a - b));
    }
  });
});
