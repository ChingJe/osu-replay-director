// A `scorebar-colour` scaled down to the GPU's side keeps its file's size: the fill is cropped to
// the health of that size, as the one that was not scaled is.
import { describe, expect, it } from 'vitest';
import { defaultSkinIni } from '@ord/core';
import { Rectangle, Texture, TextureSource } from 'pixi.js';
import type { Sprite } from 'pixi.js';
import { HealthBar } from '../src/render/hud/health.ts';
import type { Layout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';

/** A texture of `pixels` that is drawn at `drawn` (its file's size), as a scaled-down one is. */
function texture(pixels: [number, number], drawn: [number, number]): Texture {
  const source = new TextureSource({ width: pixels[0], height: pixels[1] });
  return new Texture({ source, orig: new Rectangle(0, 0, drawn[0], drawn[1]) });
}

function barOf(fill: Texture): HealthBar {
  const images: Record<string, Texture> = {
    'scorebar-bg': texture([640, 64], [640, 64]),
    'scorebar-ki': texture([40, 40], [40, 40]),
  };
  const textures = {
    image: (name: string) => images[name] ?? null,
    animation: (name: string) => (name === 'scorebar-colour' ? [fill] : []),
    frameDuration: () => 0,
  } as unknown as SkinTextures;
  return new HealthBar({ textures, ini: defaultSkinIni() });
}

/** The fill's size and how much of its picture it shows, and where the marker is, at `health`. */
function shownAt(bar: HealthBar, health: number) {
  bar.update({ health } as HudState, 0);
  const [, fill, marker] = bar.display.children as Sprite[];
  return {
    fill: [fill!.width, fill!.height],
    uvRight: fill!.texture.uvs.x1,
    markerX: marker!.x,
    box: bar.naturalBox({} as Layout).width,
  };
}

describe('the health bar of a scaled-down fill', () => {
  it.each([0.5, 1, 0.25])('is drawn as the full-size one at a health of %s', (health) => {
    const full = shownAt(barOf(texture([3000, 375], [3000, 375])), health);
    const scaled = shownAt(barOf(texture([2048, 256], [3000, 375])), health);
    expect(scaled.fill[0]).toBeCloseTo(3000 * health, 6);
    expect(scaled.fill[1]).toBeCloseTo(375, 6);
    expect(scaled.uvRight).toBeCloseTo(health, 6);
    expect(scaled.markerX).toBeCloseTo(full.markerX, 6);
    expect(scaled.box).toBeCloseTo(full.box, 6);
    expect(full.fill[0]).toBeCloseTo(3000 * health, 6);
  });

  it('is not taken for a blank one when only its pixels are that narrow', () => {
    const [, fill] = barOf(texture([2, 256], [3, 375])).display.children as Sprite[];
    expect(fill!.visible).toBe(true);
  });
});
