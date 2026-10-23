import { describe, expect, it } from 'vitest';
import type { Texture } from 'pixi.js';
import { defaultSkinIni, fileIndexKey } from '@ord/core';
import type { FileIndex, SkinManifest } from '@ord/core';
import { createRenderContext } from '../src/render/context.ts';
import type { ContextInit } from '../src/render/context.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import type { SkinResolver } from '../src/skin/types.ts';

function manifest(id: string, names: string[]): SkinManifest {
  const files: FileIndex = {};
  for (const name of names) files[fileIndexKey(`${name}.png`)] = `${name}.png`;
  return { id, files, ini: defaultSkinIni() };
}

/** The built-in skin: blank slider end circles, no slider start circle. */
const BUILTIN = manifest('builtin:clean', [
  'hitcircle',
  'hitcircleoverlay',
  'sliderendcircle',
  'sliderendcircleoverlay',
]);

/** Textures that are just the URL of the file they would be loaded from. */
function fakeTextures(skin: SkinResolver): SkinTextures {
  const texture = (url: string): Texture => url as unknown as Texture;
  return {
    image: (name) => {
      const image = skin.image(name);
      return image === null ? null : texture(image.url);
    },
    animation: (name) => skin.animation(name).map((image) => texture(image.url)),
    font: () => new Map(),
    sources: [],
    destroy: () => {},
  };
}

function sliderCircles(selected: SkinManifest) {
  const skin = createSkinResolver(selected, BUILTIN);
  const init = {
    beatmap: { difficulty: { radius: 32, preempt: 1200, fadeIn: 800 } },
    skin,
    textures: fakeTextures(skin),
    comboColours: [],
    sliderBorder: null,
    sliderTrackOverride: null,
  } as unknown as ContextInit;
  const context = createRenderContext(init);
  const url = (texture: Texture | null): string | null => texture as unknown as string | null;
  const describeCircle = (circle: typeof context.hitCircle) => ({
    circle: url(circle.circle),
    overlay: circle.overlay.map(url),
  });
  return {
    hit: describeCircle(context.hitCircle),
    start: describeCircle(context.sliderStart),
    end: describeCircle(context.sliderEnd),
  };
}

const builtin = (name: string): string => `ord://builtin/skins/clean/${name}.png`;

describe('slider end circles with the built-in fallback skin', () => {
  it('keep a user skin with its own hit circle on its hit circle', () => {
    const circles = sliderCircles(manifest('imported:user', ['hitcircle', 'hitcircleoverlay']));
    expect(circles.hit.circle).toContain('/hitcircle.png');
    expect(circles.hit.circle).not.toContain('builtin');
    expect(circles.end).toEqual(circles.hit);
    expect(circles.start).toEqual(circles.hit);
  });

  it("use the user skin's own slider end circle", () => {
    const circles = sliderCircles(
      manifest('imported:user', ['hitcircle', 'hitcircleoverlay', 'sliderendcircle']),
    );
    expect(circles.end.circle).toContain('/sliderendcircle.png');
    expect(circles.end.circle).not.toContain('builtin');
    // No overlay of its own: no overlay at all, not the fallback's.
    expect(circles.end.overlay).toEqual([]);
  });

  it('take the blank built-in circles together with the built-in hit circle', () => {
    const circles = sliderCircles(manifest('imported:user', ['cursor']));
    expect(circles.hit.circle).toBe(builtin('hitcircle'));
    expect(circles.end.circle).toBe(builtin('sliderendcircle'));
    expect(circles.end.overlay).toEqual([builtin('sliderendcircleoverlay')]);
    // The built-in skin has no slider start circle.
    expect(circles.start).toEqual(circles.hit);
  });
});
