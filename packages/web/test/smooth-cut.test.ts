/**
 * The filter of a smooth cut (`smooth-cut.ts`): what its program reads follows from the box's
 * place and the filter's area, never from the size of the picture the pool hands the filter (which
 * follows the screens of the window that draws). What the pixels are is the end-to-end test's
 * (`mask-edges.e2e.ts`).
 */
import {
  FilterSystem,
  Matrix,
  Rectangle,
  Sprite,
  Texture,
  TextureMatrix,
  TextureSource,
} from 'pixi.js';
import type { RenderSurface } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { SmoothCutFilter, maskMatrix } from '../src/render/pack/smooth-cut.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();

/**
 * A sprite of a 100×80 picture drawn at half size with its corner at (13.25, 24.5) in the world
 * (its world transform set as the renderer would have it: there is no renderer here).
 */
function placed(): Sprite {
  const texture = new Texture({ source: new TextureSource({ width: 100, height: 80 }) });
  const sprite = new Sprite(texture);
  sprite.worldTransform.set(0.5, 0, 0, 0.5, 13.25, 24.5);
  return sprite;
}

/** A filter system that only knows the area of the filter and records each use. */
function system(minX: number, minY: number) {
  const applyFilter = vi.fn();
  return {
    manager: {
      _activeFilterData: { bounds: { minX, minY } },
      applyFilter,
    } as unknown as FilterSystem,
    applyFilter,
  };
}

/** The picture the pool hands the filter: `width`×`height` texels, for an area of 60×50. */
const pooled = (width: number, height: number, resolution = 1): Texture =>
  new Texture({
    source: new TextureSource({ width, height, resolution }),
    frame: { x: 0, y: 0, width: 60, height: 50 } as never,
  });

const output = {} as RenderSurface;

describe('the filter of a smooth cut', () => {
  it('reads the same inputs through pictures of any size', () => {
    const sprite = placed();
    const filter = new SmoothCutFilter(sprite);
    const { manager, applyFilter } = system(12.5, 23);
    const read = [pooled(64, 64), pooled(1920, 1080), pooled(61, 51), pooled(1536, 864)].map(
      (input) => {
        filter.apply(manager, input, output, true);
        return filter.inputs();
      },
    );
    expect(applyFilter).toHaveBeenCalledTimes(4);
    for (const inputs of read) expect(inputs).toEqual(read[0]);
  });

  it('maps a place in its area to where the box is in the mask’s picture', () => {
    const sprite = placed();
    const minX = 12.5;
    const minY = 23;
    const matrix = maskMatrix(new Matrix(), sprite, { minX, minY }, new Matrix());
    // The sprite's corner is at (13.25, 24.5) in the world, its far corner 50×40 on.
    const corner = matrix.apply({ x: 13.25 - minX, y: 24.5 - minY });
    expect(corner.x).toBeCloseTo(0, 12);
    expect(corner.y).toBeCloseTo(0, 12);
    const far = matrix.apply({ x: 13.25 + 50 - minX, y: 24.5 + 40 - minY });
    expect(far.x).toBeCloseTo(1, 12);
    expect(far.y).toBeCloseTo(1, 12);
  });

  it('maps a place where Pixi’s alpha mask maps it, for a trimmed picture and an anchor', () => {
    // A 100×80 picture trimmed to 70×60 at (10, 5), in a 256×128 source at (30, 20).
    const source = new TextureSource({ width: 256, height: 128 });
    const texture = new Texture({
      source,
      frame: new Rectangle(30, 20, 70, 60),
      orig: new Rectangle(0, 0, 100, 80),
      trim: new Rectangle(10, 5, 70, 60),
    });
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.25, 0.5);
    sprite.worldTransform.set(0.7, 0.1, -0.2, 0.6, 41.5, 17.25);
    const coords = new TextureMatrix(texture, 0);
    coords.update();
    const bounds = { minX: 3.5, minY: -7 };
    const ours = maskMatrix(new Matrix(), sprite, bounds, coords.mapCoord);
    // Pixi's: the same steps from the picture the pool handed the filter, read at place / size.
    const input = { _source: { width: 1024, height: 512 } };
    const pixi = FilterSystem.prototype.calculateSpriteMatrix
      .call({ _activeFilterData: { inputTexture: input, bounds } } as never, new Matrix(), sprite)
      .prepend(coords.mapCoord);
    for (const place of [
      { x: 0, y: 0 },
      { x: 37.25, y: 12.5 },
      { x: 90, y: 64.75 },
    ]) {
      const a = ours.apply(place);
      const b = pixi.apply({ x: place.x / 1024, y: place.y / 512 });
      expect(a.x).toBeCloseTo(b.x, 10);
      expect(a.y).toBeCloseTo(b.y, 10);
    }
  });

  it('reads the pixel of what it cuts at the resolution of its picture', () => {
    const filter = new SmoothCutFilter(placed());
    const { manager } = system(0, 0);
    filter.apply(manager, pooled(128, 64, 2), output, false);
    expect(filter.inputs().resolution).toBe(2);
  });

  it('reads the picture the sprite shows now, once it follows it', () => {
    const sprite = placed();
    const filter = new SmoothCutFilter(sprite);
    const next = new Texture({ source: new TextureSource({ width: 40, height: 40 }) });
    sprite.texture = next;
    filter.follow();
    expect(filter.resources.uMaskTexture).toBe(next.source);
  });
});
