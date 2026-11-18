/**
 * How a style pack's picture fills its box: the cover fit scales the picture to the box's larger
 * side and centres it (the middle of a picture that is not square), and a rounded box cuts the
 * picture to its corners. A profile picture in a rounded square is drawn this way.
 */
import { Sprite, Texture } from 'pixi.js';
import type { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { ImageFrame } from '@ord/core';
import { PackView } from '../src/render/hud/pack/pack-view.ts';
import type { PackTextMeasurer } from '../src/render/hud/pack/pack-text.ts';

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
  const sprite = node.children.find((child) => child instanceof Sprite) as Sprite;
  return { sprite, mask: sprite.mask as Graphics | null };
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

  it('is cut to the box: a rounded square when it has a radius', () => {
    const { mask } = drawn(imageFrame({}), texture(200, 100));
    expect(mask).not.toBeNull();
    const bounds = mask!.getLocalBounds();
    expect([bounds.minX, bounds.minY, bounds.maxX, bounds.maxY]).toEqual([0, 0, 50, 50]);
  });

  it('is cut even without a radius, because it overflows the box', () => {
    expect(drawn(imageFrame({ radius: [0, 0, 0, 0] }), texture(200, 100)).mask).not.toBeNull();
  });
});
