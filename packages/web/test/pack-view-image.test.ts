/**
 * How a style pack's picture fills its box: the cover fit scales the picture to the box's larger
 * side and centres it (the middle of a picture that is not square), and a rounded box cuts the
 * picture to its corners. A profile picture in a rounded square is drawn this way.
 */
import { Graphics, Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { ImageFrame } from '@ord/core';
import { PackView } from '../src/render/pack/pack-view.ts';
import type { DrawablePicture } from '../src/render/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/pack/pack-text.ts';
import { cutOf } from './cut-of.ts';
import { treeOf } from './display-tree.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

// The cut of a rounded box is a smooth picture drawn on a canvas, which a unit test has none of.
useRecordingCanvases();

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
