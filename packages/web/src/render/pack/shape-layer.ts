/**
 * What shows one shape of a style pack: a Pixi `Graphics` for a shape whose edges are straight on
 * the pixel grid (a square-cornered rectangle whose size is whole device pixels), a sprite of a
 * smooth picture of the shape for the rest (see `shape-plan.ts`). The two are in `parent` side by side, the one not in use empty or
 * hidden, so that a shape that changes from the one kind to the other (a corner radius that
 * animates from 0) is shown by whichever draws it.
 */

import { Graphics, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import { colourNumber } from '@ord/core';
import type { Container } from 'pixi.js';
import { densityOf, planShape, planSliced, slicedSize } from './shape-plan.ts';
import type { RasterShape } from './shape-plan.ts';
import { shapeTextures } from './shape-textures.ts';
import type { ShapeTextures } from './shape-textures.ts';

export class ShapeLayer {
  readonly graphics = new Graphics();
  private raster: Sprite | NineSliceSprite | null = null;
  /** The key of the picture held in the cache, or null. */
  private held: string | null = null;

  private readonly parent: Container;
  private readonly textures: ShapeTextures;

  /** Puts the graphics in `parent` (first), and the picture after it when there is one. */
  constructor(parent: Container, textures: ShapeTextures = shapeTextures) {
    this.parent = parent;
    this.textures = textures;
    parent.addChild(this.graphics);
  }

  /** Shows the shape through the graphics (the caller draws it): the picture goes. */
  useGraphics(): void {
    this.#hide();
    this.#letGo();
  }

  /**
   * Shows `shape` as a smooth picture, `perUnit` device pixels to a pixel of the pack, in place of
   * what the graphics drew. A box or ellipse of no size shows nothing (a polygon's size is not
   * what it covers: its points are).
   */
  useRaster(shape: RasterShape, perUnit: number): void {
    this.graphics.clear();
    if (shape.kind !== 'polygon' && !(shape.width > 0 && shape.height > 0)) {
      this.#hide();
      this.#letGo();
      return;
    }
    const density = densityOf(perUnit);
    const plan = planSliced(shape, density) ?? planShape(shape, density);
    const sliced = plan.slice !== null;
    if (this.raster !== null && this.raster instanceof NineSliceSprite !== sliced) {
      this.raster.destroy();
      this.raster = null;
    }
    const texture = this.textures.acquire(plan);
    const before = this.held;
    this.held = plan.key;
    if (this.raster === null) {
      if (plan.slice === null) {
        this.raster = new Sprite(texture);
      } else {
        this.raster = new NineSliceSprite({ texture });
      }
      // The label tells a shape's picture from a style pack's own pictures.
      this.raster.label = 'shape';
      this.parent.addChild(this.raster);
    }
    const { raster } = this;
    raster.visible = true;
    if (raster.texture !== texture) raster.texture = texture;
    // One texel is one output pixel: the picture is laid at 1 / density, its corner a whole
    // texel before the shape's own.
    // A white picture is shown in its colour, and as clear as the colour says.
    raster.tint = plan.tint === null ? 0xffffff : colourNumber(plan.tint);
    raster.alpha = plan.tint === null ? 1 : plan.tint.a;
    raster.scale.set(1 / plan.density);
    raster.position.set(-plan.originX / plan.density, -plan.originY / plan.density);
    if (raster instanceof NineSliceSprite && plan.slice !== null) {
      raster.leftWidth = plan.slice.left;
      raster.rightWidth = plan.slice.right;
      raster.topHeight = plan.slice.top;
      raster.bottomHeight = plan.slice.bottom;
      const size = slicedSize(plan, shape);
      raster.width = size.width;
      raster.height = size.height;
    }
    // The old picture is let go of after the sprite shows the new one.
    if (before !== null) this.textures.release(before);
  }

  /** Hides the picture, and lets its sprite go of the texture the cache may now destroy. */
  #hide(): void {
    if (this.raster === null) return;
    this.raster.visible = false;
    this.raster.texture = Texture.EMPTY;
  }

  #letGo(): void {
    if (this.held === null) return;
    const key = this.held;
    this.held = null;
    this.textures.release(key);
  }

  destroy(): void {
    // The sprite goes before the picture it shows may be destroyed by the cache.
    this.raster?.destroy();
    this.raster = null;
    this.#letGo();
  }
}
