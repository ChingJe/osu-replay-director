/**
 * The blur of a pack's picture (a filter as strong as the pixels it is drawn in are many, made
 * once and let go of when the blur goes) and the radial gradient of a fill (round in a box that
 * is not square, as far as the farthest corner and beyond for a stop past 100 %).
 */
import { DOMAdapter, Sprite, Texture } from 'pixi.js';
import type { BlurFilter, Container, FillGradient, Graphics } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ImageFrame, RectFrame } from '@ord/core';
import { BLUR_QUALITY } from '../src/render/background-view.ts';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';

// The blur filter compiles a shader for a GL context that a test has none of: a stand-in that
// keeps what is asked of it.
vi.mock('pixi.js', async (importOriginal) => {
  const pixi = await importOriginal<typeof import('pixi.js')>();
  class BlurFilter {
    strength: number;
    quality: number;
    constructor(options: { strength: number; quality: number }) {
      this.strength = options.strength;
      this.quality = options.quality;
    }
    destroy(): void {}
  }
  return { ...pixi, BlurFilter };
});

const adapter = DOMAdapter.get();

// A canvas that takes the gradients the fills make their textures with.
beforeAll(() => {
  DOMAdapter.set({
    ...adapter,
    createCanvas: (width = 10, height = 10) => {
      const context = {
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {},
        translate() {},
        rotate() {},
        scale() {},
      };
      return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
    },
  });
});

afterAll(() => {
  DOMAdapter.set(adapter);
});

const MEASURER = {} as PackTextMeasurer;

function texture(width: number, height: number): Texture {
  const made = new Texture();
  Object.defineProperty(made, 'width', { value: width });
  Object.defineProperty(made, 'height', { value: height });
  return made;
}

const PICTURE = { texture: texture(100, 100), slice: null };

function imageFrame(change: Partial<ImageFrame> = {}): ImageFrame {
  return {
    type: 'image',
    id: null,
    x: 0,
    y: 0,
    width: 50,
    height: 50,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    src: { kind: 'image', source: 'avatar', id: 'a' },
    fit: 'fill',
    tint: null,
    radius: [0, 0, 0, 0],
    stroke: null,
    ...change,
  };
}

function spriteOf(view: PackView): Sprite {
  const node = view.display.children[0] as Container;
  return node.children.find((child) => child instanceof Sprite) as Sprite;
}

function drawn(view: PackView, frame: ImageFrame, resolution = 1): Sprite {
  view.update([frame], { measurer: MEASURER, picture: () => PICTURE, resolution });
  return spriteOf(view);
}

describe('the blur of a picture', () => {
  it('is a blur filter as strong as the blur in the pack’s pixels is in the picture’s', () => {
    const view = new PackView();
    const sprite = drawn(view, imageFrame({ blur: 12 }), 2);
    expect(sprite.filters).toHaveLength(1);
    const filter = (sprite.filters as unknown as unknown as BlurFilter[])[0]!;
    expect(filter.strength).toBe(24);
    // The same quality as the background clip's blur.
    expect(filter.quality).toBe(BLUR_QUALITY);
    view.destroy();
  });

  it('follows the scale of the groups it is in, down as well as up', () => {
    const view = new PackView();
    const group = (scale: number) => ({
      type: 'group',
      id: null,
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      originX: 0,
      originY: 0,
      rotation: 0,
      scaleX: scale,
      scaleY: scale,
      opacity: 1,
      blend: 'normal',
      clip: false,
      radius: [0, 0, 0, 0],
      children: [imageFrame({ blur: 10 })],
    });
    const strengthIn = (scale: number): number => {
      view.update([group(scale) as never], {
        measurer: MEASURER,
        picture: () => PICTURE,
        resolution: 2,
      });
      const holder = view.display.children[0] as Container;
      const inner = (holder.children[0] as Container).children[0] as Container;
      const sprite = inner.children.find((child) => child instanceof Sprite) as Sprite;
      return (sprite.filters as unknown as BlurFilter[])[0]!.strength;
    };
    expect(strengthIn(1)).toBe(20);
    expect(strengthIn(0.5)).toBe(10);
    expect(strengthIn(3)).toBe(60);
    view.destroy();
  });

  it('has no filter without a blur', () => {
    const view = new PackView();
    expect(drawn(view, imageFrame()).filters).toBeFalsy();
    view.destroy();
  });

  it('keeps its filter while the blur changes, and follows the strength it is drawn at', () => {
    const view = new PackView();
    const first = (drawn(view, imageFrame({ blur: 4 })).filters as unknown as BlurFilter[])[0]!;
    const second = (drawn(view, imageFrame({ blur: 9 })).filters as unknown as BlurFilter[])[0]!;
    expect(second).toBe(first);
    expect(second.strength).toBe(9);
    const third = (
      drawn(view, imageFrame({ blur: 9 }), 0.5).filters as unknown as BlurFilter[]
    )[0]!;
    expect(third).toBe(first);
    expect(third.strength).toBe(4.5);
    view.destroy();
  });

  it('does not put the filter on again while it is there', () => {
    const view = new PackView();
    const first = drawn(view, imageFrame({ blur: 4 })).filters;
    expect(drawn(view, imageFrame({ blur: 4 })).filters).toBe(first);
    view.destroy();
  });

  it('is taken off when the blur goes, and put on again by the next one', () => {
    const view = new PackView();
    const sprite = drawn(view, imageFrame({ blur: 4 }));
    expect(sprite.filters).toHaveLength(1);
    expect(drawn(view, imageFrame()).filters).toBeFalsy();
    expect(drawn(view, imageFrame({ blur: 6 })).filters).toHaveLength(1);
    view.destroy();
  });

  it('is on the new picture when the picture comes back after a frame without one', () => {
    const view = new PackView();
    drawn(view, imageFrame({ blur: 5 }));
    view.update([imageFrame({ blur: 5 })], {
      measurer: MEASURER,
      picture: () => null,
      resolution: 1,
    });
    const back = drawn(view, imageFrame({ blur: 5 }));
    expect(back.filters).toHaveLength(1);
    expect((back.filters as unknown as BlurFilter[])[0]!.strength).toBe(5);
    view.destroy();
  });
});

function rectFrame(change: Partial<RectFrame>): RectFrame {
  return {
    type: 'rect',
    id: null,
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    radius: [0, 0, 0, 0],
    fill: null,
    stroke: null,
    shadow: null,
    ...change,
  };
}

const STOP = (a: number, at: number | null) =>
  ({ colour: { kind: 'colour', r: 0, g: 0, b: 0, a }, at }) as const;

describe('a radial gradient fill', () => {
  /** What the fill of the rectangle is, read before the view lets go of it. */
  function fillOf(frame: RectFrame) {
    const view = new PackView();
    view.update([frame], { measurer: MEASURER, picture: () => null, resolution: 1 });
    const graphics = (view.display.children[0] as Container).children[0] as Graphics;
    const fills = graphics.context.instructions.filter((entry) => entry.action === 'fill');
    const fill = (fills[0]!.data as { style: { fill: FillGradient } }).style.fill;
    const read = {
      type: fill.type,
      textureSpace: fill.textureSpace,
      center: fill.center === null ? null : { ...fill.center },
      outerRadius: fill.outerRadius,
      offsets: fill.colorStops.map((stop) => stop.offset),
      /** Where the corners of the gradient's texture are in the shape's pixels. */
      corners: [fill.transform.apply({ x: 0, y: 0 }), fill.transform.apply({ x: 256, y: 256 })].map(
        (point) => [point.x, point.y],
      ),
    };
    view.destroy();
    return read;
  }

  it('is round in a box that is not square, centred on it, as far as its farthest corner', () => {
    const fill = fillOf(
      rectFrame({ fill: { kind: 'gradient', radial: true, stops: [STOP(0, 0.5), STOP(1, 1)] } }),
    );
    expect(fill.type).toBe('radial');
    // In the box's own pixels, so that the circle is a circle whatever the box's shape.
    expect(fill.textureSpace).toBe('global');
    expect(fill.center).toEqual({ x: 100, y: 50 });
    expect(fill.outerRadius).toBeCloseTo(Math.hypot(200, 100) / 2, 9);
    expect(fill.offsets).toEqual([0.5, 1]);
    // The texture is the square that holds the circle, centred on it.
    const radius = Math.hypot(200, 100) / 2;
    expect(fill.corners[0]![0]).toBeCloseTo(100 - radius, 9);
    expect(fill.corners[0]![1]).toBeCloseTo(50 - radius, 9);
    expect(fill.corners[1]![0]).toBeCloseTo(100 + radius, 9);
    expect(fill.corners[1]![1]).toBeCloseTo(50 + radius, 9);
  });

  it('reaches further for a stop past 100 %, and spreads its stops over the longer radius', () => {
    const fill = fillOf(
      rectFrame({
        fill: { kind: 'gradient', radial: true, stops: [STOP(0, 0.55), STOP(0.7, 1.3)] },
      }),
    );
    expect(fill.outerRadius).toBeCloseTo((Math.hypot(200, 100) / 2) * 1.3, 9);
    expect(fill.offsets[0]).toBeCloseTo(0.55 / 1.3, 9);
    expect(fill.offsets[1]).toBe(1);
  });

  it('does not change a linear gradient', () => {
    const fill = fillOf(
      rectFrame({
        fill: { kind: 'gradient', angle: 90, stops: [STOP(0, null), STOP(1, null)] },
      }),
    );
    expect(fill.type).toBe('linear');
    expect(fill.textureSpace).toBe('local');
    expect(fill.offsets).toEqual([0, 1]);
  });
});
