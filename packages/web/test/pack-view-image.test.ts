/**
 * How a style pack's picture fills its box: the cover fit scales the picture to the box's larger
 * side and centres it (the middle of a picture that is not square), and a rounded box cuts the
 * picture to its corners. A profile picture in a rounded square is drawn this way.
 */
import { Graphics, Sprite, Texture } from 'pixi.js';
import type { Container, NineSliceSprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { ImageFrame } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { DrawablePicture } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import { shapeTextures } from '../src/render/pack/shape-textures.ts';
import { cutOf } from './cut-of.ts';
import { treeOf } from './display-tree.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

// The cut of a rounded box is a smooth picture drawn on a canvas, which a unit test has none of.
const recording = useRecordingCanvases();

const CONTEXT = { measurer: {} as PackTextMeasurer, resolution: 1 };

/** A texture of `width`×`height` without pixels behind it. */
function texture(width: number, height: number): Texture {
  const made = new Texture();
  Object.defineProperty(made, 'width', { value: width });
  Object.defineProperty(made, 'height', { value: height });
  return made;
}

function imageFrame(change: Partial<ImageFrame>): ImageFrame {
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
    fit: 'cover',
    tint: null,
    radius: [2, 2, 2, 2],
    stroke: null,
    ...change,
  };
}

/** The sprite and the mask the view draws the picture with. */
function drawn(frame: ImageFrame, picture: Texture) {
  const view = new PackView();
  view.update([frame], { ...CONTEXT, picture: () => ({ texture: picture, slice: null }) });
  const node = view.display.children[0] as Container;
  const sprite = node.children.find(
    (child) => child instanceof Sprite && child.label !== 'shape',
  ) as Sprite;
  return { sprite, mask: cutOf(sprite) };
}

describe('a picture with the cover fit', () => {
  it('fills its square and shows the middle of a picture that is not square', () => {
    const { sprite } = drawn(imageFrame({}), texture(200, 100));
    expect(sprite.scale.x).toBe(0.5);
    expect(sprite.scale.y).toBe(0.5);
    expect(sprite.position.x).toBe(-25);
    expect(sprite.position.y).toBe(0);
    const tall = drawn(imageFrame({}), texture(100, 400)).sprite;
    expect(tall.scale.x).toBe(0.5);
    expect(tall.position.x).toBe(0);
    expect(tall.position.y).toBe(-75);
  });

  it('is cut to the box: a smooth rounded square (a sprite) when it has a radius', () => {
    const { mask } = drawn(imageFrame({}), texture(200, 100));
    expect(mask).toBeInstanceOf(Sprite);
    // The picture of the box has one texel more on every side, for its smooth edge.
    const sprite = mask as Sprite;
    expect([sprite.x, sprite.y, sprite.x + sprite.width, sprite.y + sprite.height]).toEqual([
      -1, -1, 51, 51,
    ]);
  });

  it('is cut even without a radius, because it overflows the box: a Graphics, on the pixels', () => {
    const { mask } = drawn(imageFrame({ radius: [0, 0, 0, 0] }), texture(200, 100));
    expect(mask).toBeInstanceOf(Graphics);
    const bounds = mask!.getLocalBounds();
    expect([bounds.minX, bounds.minY, bounds.maxX, bounds.maxY]).toEqual([0, 0, 50, 50]);
  });

  it('is not cut when it fits its square box', () => {
    const { mask } = drawn(imageFrame({ radius: [0, 0, 0, 0], fit: 'fill' }), texture(200, 100));
    expect(mask).toBeNull();
  });
});

/** What a view shows after it was given `frames` in turn. */
function shownAfter(...frames: readonly (readonly [ImageFrame, DrawablePicture | null])[]) {
  const view = new PackView();
  for (const [frame, picture] of frames) {
    view.update([frame], { ...CONTEXT, picture: () => picture });
  }
  const shown = treeOf(view.display);
  view.destroy();
  return JSON.stringify(shown);
}

describe('a view that stays alive', () => {
  const plain: DrawablePicture = { texture: texture(200, 100), slice: null };
  const framed: DrawablePicture = { texture: texture(40, 40), slice: [4, 4, 4, 4] };
  const outlined = { width: 3, colour: { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } } as const;

  it('cuts a picture that replaces a nine-slice one at the same place, as a new view does', () => {
    const second = imageFrame({ stroke: outlined });
    const fresh = shownAfter([second, plain]);
    expect(fresh).toContain('mask');
    expect(shownAfter([imageFrame({}), framed], [second, plain])).toBe(fresh);
  });

  it('cuts a nine-slice picture that replaces a plain one, as a new view does', () => {
    const second = imageFrame({ fit: 'fill', radius: [6, 6, 6, 6] });
    expect(shownAfter([imageFrame({}), plain], [second, framed])).toBe(
      shownAfter([second, framed]),
    );
  });

  it('draws no cut and no border after a frame without a picture, as a new view does', () => {
    const drawn = imageFrame({ stroke: outlined });
    expect(shownAfter([drawn, plain], [drawn, null])).toBe(shownAfter([drawn, null]));
  });

  it('draws again as a new view does when the picture comes back', () => {
    const frame = imageFrame({ stroke: outlined });
    const fresh = shownAfter([frame, framed]);
    expect(shownAfter([frame, plain], [frame, null], [frame, framed])).toBe(fresh);
    expect(shownAfter([frame, framed], [imageFrame({ width: 0 }), framed], [frame, framed])).toBe(
      fresh,
    );
  });
});

describe('the border of a picture', () => {
  const PICTURE: DrawablePicture = { texture: texture(200, 100), slice: null };
  const line = { width: 3, colour: { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } } as const;
  // A size of its own: the views of the tests above keep the pictures of their cuts.
  const bordered = (change: Partial<ImageFrame>): ImageFrame =>
    imageFrame({ width: 64, height: 48, ...change });

  /** A view that shows `frame`, drawn at `resolution`. */
  function shown(frame: ImageFrame, resolution = 1, view = new PackView()) {
    view.update([frame], { ...CONTEXT, resolution, picture: () => PICTURE });
    return view;
  }

  /** The parts of the picture's node: its sprite, the border's holder, its Graphics and picture. */
  function partsOf(view: PackView) {
    const node = view.display.children[0] as Container;
    const holder = node.children.find((child) => child.label === 'border') as Container;
    const sprite = node.children.find(
      (child) => child instanceof Sprite && child.label !== 'shape',
    ) as Sprite;
    return {
      node,
      sprite,
      holder,
      graphics: holder.children[0] as Graphics,
      picture: holder.children[1] as Sprite | NineSliceSprite | undefined,
    };
  }

  it('is a smooth picture when the box is rounded, above the picture and apart from its cut', () => {
    const view = shown(bordered({ stroke: line, radius: [8, 8, 8, 8] }));
    const { node, sprite, holder, graphics, picture } = partsOf(view);
    expect(graphics.context.instructions).toHaveLength(0);
    expect(picture!.visible).toBe(true);
    expect(picture!.label).toBe('shape');
    // The picture of the border is not what cuts the picture.
    expect(cutOf(sprite)).toBeInstanceOf(Sprite);
    expect(cutOf(sprite)).not.toBe(picture);
    expect(node.children.indexOf(holder)).toBeGreaterThan(node.children.indexOf(sprite));
    // The cut and the border: two pictures.
    expect(recording.made).toHaveLength(2);
    view.destroy();
  });

  it('stays a Graphics when the box is square and on whole device pixels', () => {
    // A line of 2 is whole at every one of these densities, as the box is.
    const whole = { ...line, width: 2 };
    for (const resolution of [1, 1.5, 2]) {
      const view = shown(bordered({ stroke: whole, radius: [0, 0, 0, 0], width: 60 }), resolution);
      const { graphics, picture } = partsOf(view);
      expect(graphics.context.instructions.length).toBeGreaterThan(0);
      expect(picture).toBeUndefined();
      view.destroy();
    }
    expect(recording.made).toHaveLength(0);
  });

  it('is a smooth picture when the square box is not on whole device pixels', () => {
    const view = shown(bordered({ stroke: line, radius: [0, 0, 0, 0] }), 2 / 3);
    const { graphics, picture } = partsOf(view);
    expect(graphics.context.instructions).toHaveLength(0);
    expect(picture!.visible).toBe(true);
    // The fill is none: only the stroke is drawn.
    expect(recording.made[0]!.painted.map((paint) => paint.action)).toEqual(['stroke']);
    view.destroy();
  });

  it('is drawn again only when its look or its density changes', () => {
    const view = shown(bordered({ stroke: line }));
    const made = recording.made.length;
    shown(bordered({ stroke: line, x: 40.5, opacity: 0.5 }), 1, view);
    expect(recording.made).toHaveLength(made);
    shown(bordered({ stroke: { ...line, width: 4 } }), 1, view);
    expect(recording.made).toHaveLength(made + 1);
    shown(bordered({ stroke: { ...line, width: 4 } }), 2, view);
    // The cut and the border, both at the new density.
    expect(recording.made).toHaveLength(made + 3);
    view.destroy();
  });

  it('lets go of its picture when the picture goes, when it turns square, and when the view goes', () => {
    const start = shapeTextures.count;
    const view = shown(bordered({ stroke: line, fit: 'fill' }));
    // Gone with the picture: the view draws nothing.
    view.update([bordered({ stroke: line, fit: 'fill' })], { ...CONTEXT, picture: () => null });
    expect(partsOf(view).picture?.visible ?? false).toBe(false);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(start);
    // Back, then square and whole: a Graphics again, with no picture held.
    shown(bordered({ stroke: line, fit: 'fill' }), 1, view);
    shown(bordered({ stroke: line, fit: 'fill', radius: [0, 0, 0, 0] }), 1, view);
    expect(partsOf(view).graphics.context.instructions.length).toBeGreaterThan(0);
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(start);
    shown(bordered({ stroke: line, fit: 'fill' }), 1, view);
    expect(shapeTextures.count).toBe(start + 2);
    view.destroy();
    shapeTextures.clear();
    expect(shapeTextures.count).toBe(start);
  });

  it('draws nothing, and holds no picture, without a stroke', () => {
    const view = shown(bordered({ fit: 'fill' }));
    const { graphics, picture } = partsOf(view);
    expect(graphics.context.instructions).toHaveLength(0);
    expect(picture?.visible ?? false).toBe(false);
    // The cut alone.
    expect(recording.made).toHaveLength(1);
    view.destroy();
  });
});
