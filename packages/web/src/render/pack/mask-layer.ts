/**
 * What cuts a group (its `clip`) or a picture (its rounded corners, or a picture that overflows
 * its box) of a style pack to its box. The renderer draws no antialiasing, so a mask drawn as a
 * Pixi `Graphics` (a stencil) has hard edges, which are right only for a box with square corners,
 * whose edges are straight on the pixel grid when it is not turned. A box with a rounded corner
 * cuts with a sprite of a smooth white picture of the box instead, through a filter of its own
 * (`SmoothCutFilter`), which lets through as much of a pixel as the picture covers, so that the
 * edge of the cut is as smooth as the edge of a rounded shape (see `shape-plan.ts`). The filter
 * cuts as Pixi's alpha mask of a sprite would, but from inputs that are the same in every window,
 * so that the preview and the export cut a frame alike (see `smooth-cut.ts`).
 * The picture is one of the pictures of shapes (`shape-textures.ts`): drawn once for a size, a
 * radius and a density, never for a place or a time, and shared by every cut that is alike.
 *
 * A smooth cut has Pixi draw what it cuts into a picture of its own first, clear, and lay that
 * picture over what lies behind it with normal blending. So what blends with what lies behind it
 * otherwise than normally (adds, multiplies or screens) is cut by the stencil, hard-edged, as
 * every box was before: against the clear picture, a node that adds or screens comes out as if
 * drawn normally, and one that multiplies comes out black. A smooth edge needs the picture of its
 * own; such a blend needs to be drawn straight over what lies behind it.
 *
 * The object that cuts is a child of `parent` (the node's own display object), so that it moves,
 * turns and scales with the node; the mask is never drawn itself. A box that changes from the
 * one kind to the other (a radius that animates from 0, or a blend that changes) drops the object
 * of the old kind.
 */

import { Graphics, Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import type { Radii } from '@ord/core';
import { drawMask } from './pack-shapes.ts';
import { densityOf, planShape } from './shape-plan.ts';
import type { BoxShape } from './shape-plan.ts';
import { shapeTextures } from './shape-textures.ts';
import { SmoothCutEffect } from './smooth-cut.ts';
import type { ShapeTextures } from './shape-textures.ts';

const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

export class MaskLayer {
  /** The stencil of a box with square corners (or of no size), or null. */
  private graphics: Graphics | null = null;
  /** The smooth picture of a rounded box, or null. */
  private sprite: Sprite | null = null;
  /** The key of the picture the sprite shows, held in the cache, or null. */
  private held: string | null = null;
  /** What the stencil was last drawn for: the box. */
  private graphicsDrawn = '';
  /** What the sprite's picture was last chosen for: the box and the density. */
  private spriteDrawn = '';
  /** What was last cut, so that the cut can be taken off it again. */
  private target: Container | null = null;
  /** The effect that cuts `target` with the sprite, while it does, or null. */
  private effect: SmoothCutEffect | null = null;

  private readonly parent: Container;
  private readonly textures: ShapeTextures;

  constructor(parent: Container, textures: ShapeTextures = shapeTextures) {
    this.parent = parent;
    this.textures = textures;
  }

  /**
   * Cuts `target` to a box of `width`×`height` at the top left of `parent`, with the corner radii
   * `radius`; a rounded box is drawn at `perUnit` device pixels to a pixel of `parent`. `blends`
   * tells whether `target`, or anything in it, blends otherwise than normally: it is then cut by
   * the stencil even when rounded (see above).
   */
  cut(
    target: Container,
    width: number,
    height: number,
    radius: Radii,
    perUnit: number,
    blends: boolean,
  ): void {
    if (this.target !== null && this.target !== target) this.uncut();
    this.target = target;
    const smooth = !blends && width > 0 && height > 0 && radius.some((corner) => corner > 0);
    if (smooth) {
      const sprite = this.#smooth(width, height, radius, densityOf(perUnit));
      if (target.mask) target.mask = null;
      if (this.effect === null) {
        this.effect = new SmoothCutEffect(sprite);
        target.addEffect(this.effect);
      }
      // The object of the other kind goes once the target no longer cuts with it.
      this.#dropGraphics();
    } else {
      this.#dropEffect(target);
      const stencil = this.#hard(width, height, radius);
      if (target.mask !== stencil) target.mask = stencil;
      this.#dropSprite();
    }
  }

  /** Takes the cut off what it was put on, and lets go of what it was drawn with. */
  uncut(): void {
    const target = this.target;
    this.target = null;
    if (target !== null) {
      this.#dropEffect(target);
      if (!target.destroyed) target.mask = null;
    }
    this.#dropGraphics();
    this.#dropSprite();
  }

  destroy(): void {
    this.uncut();
  }

  #hard(width: number, height: number, radius: Radii): Graphics {
    if (this.graphics === null) {
      this.graphics = new Graphics();
      this.graphics.label = 'mask';
      this.parent.addChild(this.graphics);
    }
    const key = `${width}|${height}|${radius.join(',')}`;
    if (key !== this.graphicsDrawn) {
      this.graphicsDrawn = key;
      drawMask(this.graphics, width, height, radius);
    }
    return this.graphics;
  }

  #smooth(width: number, height: number, radius: Radii, density: number): Sprite {
    if (this.sprite === null) {
      this.sprite = new Sprite(Texture.EMPTY);
      // A picture of a shape, not one of the style pack's own pictures.
      this.sprite.label = 'shape';
      // Never drawn itself, nor counted in the bounds of what holds it: only read by the cut.
      this.sprite.renderable = false;
      this.sprite.measurable = false;
      this.parent.addChild(this.sprite);
    }
    const sprite = this.sprite;
    const key = `${width}|${height}|${radius.join(',')}|${density}`;
    if (key === this.spriteDrawn) return sprite;
    this.spriteDrawn = key;
    // The box as a rounded rectangle drawn white, whole: a sprite that is a mask cannot be cut
    // into nine and stretched (see `planSliced`), so the picture is the box at its own size.
    const box: BoxShape = {
      kind: 'box',
      width,
      height,
      radius,
      fill: WHITE,
      stroke: null,
      shadow: null,
    };
    const plan = planShape(box, density);
    const texture = this.textures.acquire(plan);
    const before = this.held;
    this.held = plan.key;
    sprite.texture = texture;
    // One texel is one output pixel, as a shape's picture is laid (see `ShapeLayer`): at
    // 1 / density, its corner a whole texel before the box's own.
    sprite.scale.set(1 / plan.density);
    sprite.position.set(-plan.originX / plan.density, -plan.originY / plan.density);
    // The cut reads the new picture from now on, so that the old one may be destroyed.
    this.effect?.filter.follow();
    // The old picture is let go of after the sprite shows the new one.
    if (before !== null) this.textures.release(before);
    return sprite;
  }

  #dropGraphics(): void {
    if (this.graphics === null) return;
    this.graphics.destroy();
    this.graphics = null;
    this.graphicsDrawn = '';
  }

  /** Takes the effect off `target` and destroys its filter (which holds the sprite's picture). */
  #dropEffect(target: Container): void {
    if (this.effect === null) return;
    if (!target.destroyed) target.removeEffect(this.effect);
    this.effect.destroy();
    this.effect = null;
  }

  /** The sprite goes before the picture it shows may be destroyed by the cache. */
  #dropSprite(): void {
    if (this.target !== null) this.#dropEffect(this.target);
    if (this.sprite !== null) {
      this.sprite.texture = Texture.EMPTY;
      this.sprite.destroy();
      this.sprite = null;
    }
    this.spriteDrawn = '';
    if (this.held !== null) {
      const key = this.held;
      this.held = null;
      this.textures.release(key);
    }
  }
}
