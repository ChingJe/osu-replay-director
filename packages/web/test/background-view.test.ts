/**
 * The beatmap background's view: the picture covers the frame, centred, with nothing off its
 * edges; with blur it is enlarged by twice the strength on every side and carries the blur
 * filter, which a blur of nothing takes off; the dimming layer covers what the picture covers, its
 * opacity and visibility; and a background without a picture is only black under its dimming.
 */
import { Texture, TextureSource } from 'pixi.js';
import type { BlurFilter, Container, Graphics, Sprite } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BackgroundView } from '../src/render/background-view.ts';

/** A picture of a given size; nothing is drawn with it. */
function picture(width: number, height: number): Texture {
  return new Texture({ source: new TextureSource({ width, height }) });
}

/** The parts of a view's display: the picture (when it has one) and the dimming. */
function partsOf(view: BackgroundView): { sprite: Sprite | null; dimming: Graphics } {
  const [first, second] = view.display.children as Container[];
  return second === undefined
    ? { sprite: null, dimming: first as Graphics }
    : { sprite: first as Sprite, dimming: second as Graphics };
}

const blurOf = ({ filters }: Sprite): number => (filters as BlurFilter[])[0]!.strength;

const FRAME = { width: 1600, height: 900 };

// PixiJS asks a canvas for a WebGL context to learn the shader precision the first time a filter is
// made; there is no page here, so it is given one that answers.
beforeAll(() => {
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
});
afterAll(() => vi.unstubAllGlobals());

describe('BackgroundView', () => {
  it('covers the frame without blur, centred, with nothing off its edges', () => {
    const view = new BackgroundView(picture(1000, 1000));
    view.update(FRAME, { blur: 0, dim: 0.5 });
    const { sprite } = partsOf(view);
    // A square picture is scaled to the frame's width and its middle shows.
    expect(sprite!.scale.x).toBeCloseTo(1.6);
    expect(sprite!.position.x).toBeCloseTo(0);
    expect(sprite!.position.y).toBeCloseTo((900 - 1600) / 2);
    expect(sprite!.filters).toBeFalsy();
    view.destroy();
  });

  it('blurs by the share of the frame it is told, however small the canvas the frame is on', () => {
    const view = new BackgroundView(picture(1600, 900));
    view.update(FRAME, { blur: 12, dim: 0 }, 0.5);
    const drawn = partsOf(view).sprite!;
    expect(blurOf(drawn)).toBe(6);
    const { width } = drawn;
    view.update(FRAME, { blur: 12, dim: 0 });
    expect(blurOf(drawn)).toBe(12);
    expect(drawn.width).toBe(width);
    view.destroy();
  });

  it('is enlarged by twice the strength on every side with blur, and filtered', () => {
    const view = new BackgroundView(picture(1600, 900));
    view.update(FRAME, { blur: 20, dim: 0 });
    const { sprite } = partsOf(view);
    // Room for the blur on every side: the height needs more of it than the width does.
    expect(sprite!.scale.x).toBeCloseTo((900 + 80) / 900);
    expect(sprite!.position.x).toBeCloseTo(800);
    expect(sprite!.position.y).toBeCloseTo(450);
    expect(sprite!.filters).toHaveLength(1);
    view.destroy();
  });

  it('takes the filter off when the blur goes to nothing and puts it back', () => {
    const view = new BackgroundView(picture(1600, 900));
    const { sprite } = partsOf(view);
    view.update(FRAME, { blur: 12, dim: 0 });
    const filters = sprite!.filters;
    view.update(FRAME, { blur: 0, dim: 0 });
    expect(sprite!.filters).toBeNull();
    view.update(FRAME, { blur: 12, dim: 0 });
    expect(sprite!.filters).toEqual(filters);
    view.destroy();
  });

  it('darkens by the dimming layer’s opacity, and hides the layer when there is none', () => {
    const view = new BackgroundView(picture(100, 100));
    const { dimming } = partsOf(view);
    view.update(FRAME, { blur: 0, dim: 0.7 });
    expect(dimming.alpha).toBeCloseTo(0.7);
    expect(dimming.visible).toBe(true);
    view.update(FRAME, { blur: 0, dim: 0 });
    expect(dimming.visible).toBe(false);
    view.destroy();
  });

  /** The edges of a box in the frame's units. */
  const edges = ({ minX, minY, maxX, maxY }: Graphics['bounds']): number[] =>
    [minX, minY, maxX, maxY].map((edge) => Math.round(edge * 1000) / 1000);
  /** What the dimming layer, or the graphics that cut the picture, covers. */
  const covered = (part: Graphics): number[] => edges(part.bounds);
  /** What a picture that is not cut covers. */
  const drawn = (sprite: Sprite): number[] => edges(sprite.getBounds());

  const SHAPES = [
    { shape: 'a 16:9 frame', frame: FRAME },
    { shape: 'a 9:16 frame', frame: { width: 900, height: 1600 } },
  ];

  for (const { shape, frame } of SHAPES) {
    for (const [width, height] of [
      [1600, 900],
      [1200, 900],
      [900, 1600],
    ] as const) {
      it(`darkens all of a ${width}×${height} picture in ${shape}, what overflows the frame too`, () => {
        const view = new BackgroundView(picture(width, height));
        view.update(frame, { blur: 0, dim: 0.9 });
        const { sprite, dimming } = partsOf(view);
        expect(covered(dimming)).toEqual(drawn(sprite!));
        const [left, top, right, bottom] = covered(dimming);
        expect(left).toBeLessThanOrEqual(0);
        expect(top).toBeLessThanOrEqual(0);
        expect(right).toBeGreaterThanOrEqual(frame.width);
        expect(bottom).toBeGreaterThanOrEqual(frame.height);
        view.destroy();
      });
    }

    it(`cuts a blurred picture to what it darkens, in ${shape}`, () => {
      const view = new BackgroundView(picture(1600, 900));
      view.update(frame, { blur: 20, dim: 0.9 });
      const { sprite, dimming } = partsOf(view);
      expect(covered(sprite!.mask as Graphics)).toEqual(covered(dimming));
      const scale = Math.max((frame.width + 80) / 1600, (frame.height + 80) / 900);
      const [left, , right] = covered(dimming);
      expect(right! - left!).toBeCloseTo(1600 * scale);
      // A picture that is sharp again is drawn whole.
      view.update(frame, { blur: 0, dim: 0.9 });
      expect(sprite!.mask).toBeFalsy();
      expect(covered(dimming)).toEqual(drawn(sprite!));
      view.destroy();
    });
  }

  for (const blur of [0, 20]) {
    it(`following is enlarged and shifted within its own outline, with blur ${blur}`, () => {
      const view = new BackgroundView(picture(1600, 900));
      const { sprite } = partsOf(view);
      view.update(FRAME, { blur, dim: 0 });
      const still = sprite!.texture;
      const scale = sprite!.scale.x;
      const centre = { x: 800, y: 450 };
      for (const side of [-1, 1]) {
        const follow = { x: side * 0.1, y: -side * 0.1, zoom: 1.2 };
        view.update(FRAME, { blur, dim: 0, follow });
        expect(sprite!.scale.x).toBeCloseTo(scale * 1.2);
        expect(sprite!.position.x).toBeCloseTo(centre.x + side * 160);
        expect(sprite!.position.y).toBeCloseTo(centre.y - side * 90);
        const outline = (sprite!.mask as Graphics).bounds;
        const width = still.width * scale;
        const height = still.height * scale;
        expect(outline.minX).toBeCloseTo(centre.x - width / 2);
        expect(outline.maxY).toBeCloseTo(centre.y + height / 2);
        expect(covered(partsOf(view).dimming)).toEqual(covered(sprite!.mask as Graphics));
        // The picture covers its outline, and with it the frame, however far it goes.
        const halfWidth = (still.width * sprite!.scale.x) / 2;
        const halfHeight = (still.height * sprite!.scale.y) / 2;
        expect(sprite!.position.x - halfWidth).toBeLessThanOrEqual(outline.minX + 1e-6);
        expect(sprite!.position.x + halfWidth).toBeGreaterThanOrEqual(outline.maxX - 1e-6);
        expect(sprite!.position.y - halfHeight).toBeLessThanOrEqual(outline.minY + 1e-6);
        expect(sprite!.position.y + halfHeight).toBeGreaterThanOrEqual(outline.maxY - 1e-6);
      }
      view.update(FRAME, { blur, dim: 0 });
      expect(sprite!.mask).toBeFalsy();
      expect(sprite!.scale.x).toBeCloseTo(scale);
      expect(view.display.children).toHaveLength(2);
      view.destroy();
    });
  }

  it('lets the edges of a blurred picture fade out where nothing darkens it', () => {
    const view = new BackgroundView(picture(1600, 900));
    const { sprite } = partsOf(view);
    view.update(FRAME, { blur: 20, dim: 0 });
    expect(sprite!.mask).toBeFalsy();
    view.update(FRAME, { blur: 20, dim: 0.1 });
    expect(sprite!.mask).toBeTruthy();
    view.update(FRAME, { blur: 20, dim: 0 });
    expect(sprite!.mask).toBeFalsy();
    view.destroy();
  });

  it('without a picture is black under its dimming layer', () => {
    const view = new BackgroundView(null);
    view.update(FRAME, { blur: 0, dim: 1 });
    const { sprite, dimming } = partsOf(view);
    expect(sprite).toBeNull();
    expect(dimming.visible).toBe(true);
    view.destroy();
  });
});
