/**
 * The few ways the compositor puts things on a target: clearing it to black, drawing a display
 * object under a map (the clip's transform) and a crop, blending pictures. All of
 * it draws as a child of a container of its own, because the alpha and blend mode of the container
 * a render starts from are not applied. `target` null is the renderer's canvas.
 */

import { BlurFilter, Container, Graphics, Matrix, RenderTexture, Sprite } from 'pixi.js';
import type { Filter, WebGLRenderer } from 'pixi.js';
import type { Affine } from '../../geometry/affine.ts';
import { BLUR_QUALITY } from '../../render/background-view.ts';

/** A box in frame pixels. */
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export class DrawKit {
  private readonly pixi: WebGLRenderer;
  private readonly size: { readonly width: number; readonly height: number };
  private readonly holder = new Container();
  private readonly empty = new Container();
  private readonly outer = new Container();
  private readonly inner = new Container();
  private readonly mask = new Graphics();
  private readonly sprite = new Sprite();
  /** The sprite and its holder that pass a target through a filter (`filterBelow`). */
  private readonly copier = new Sprite();
  private readonly copyHolder = new Container({ children: [this.copier] });
  /** The filter of `blurBelow`, made on first use. */
  private blur: BlurFilter | null = null;
  private readonly textures = new Map<string, RenderTexture>();
  private floatWarned = false;

  constructor(pixi: WebGLRenderer, size: { readonly width: number; readonly height: number }) {
    this.pixi = pixi;
    this.size = size;
    this.outer.addChild(this.inner);
  }

  /** The render texture called `name`, made on first use, of the frame's size. */
  texture(name: string, float = false): RenderTexture {
    let texture = this.textures.get(name);
    if (!texture) {
      const { width, height } = this.size;
      texture = RenderTexture.create({
        width,
        height,
        resolution: 1,
        ...(float ? { format: 'rgba16float' as const } : {}),
      });
      this.textures.set(name, texture);
    }
    return texture;
  }

  /** Whether the GPU renders into float textures (the motion blur's sum is one). */
  floatTargets(): boolean {
    const supported = Boolean(this.pixi.context.extensions.colorBufferFloat);
    if (!supported && !this.floatWarned) {
      this.floatWarned = true;
      console.warn('No float render targets: the motion blur is summed in 8 bits.');
    }
    return supported;
  }

  /** Clears `target` to opaque black. */
  clearBlack(target: RenderTexture | null): void {
    this.pixi.render(
      target === null
        ? { container: this.empty, clear: true }
        : { container: this.empty, target, clear: true },
    );
  }

  /** Clears `target` to transparent black. */
  clearTransparent(target: RenderTexture): void {
    this.pixi.render({
      container: this.empty,
      target,
      clear: true,
      clearColor: [0, 0, 0, 0],
    });
  }

  /** Draws `display` over what is in `target`, as it is. */
  draw(display: Container, target: RenderTexture | null): void {
    this.holder.addChild(display);
    this.pixi.render(
      target === null
        ? { container: this.holder, clear: false }
        : { container: this.holder, target, clear: false },
    );
    this.holder.removeChild(display);
  }

  /**
   * Draws `contents` (in this order) over what is in `target` after `map`, at `opacity` (the
   * alpha of each of them), cut to `crop` (frame pixels, before `map`) when given.
   */
  drawMapped(
    contents: readonly Container[],
    map: Affine,
    opacity: number,
    crop: PixelBox | null,
    target: RenderTexture | null,
  ): void {
    const { outer, inner, mask } = this;
    outer.setFromMatrix(new Matrix(map.a, map.b, map.c, map.d, map.tx, map.ty));
    outer.alpha = opacity;
    inner.addChild(...contents);
    if (crop !== null) {
      mask
        .clear()
        .rect(crop.x, crop.y, Math.max(0, crop.width), Math.max(0, crop.height))
        .fill(0xffffff);
      outer.addChild(mask);
      inner.mask = mask;
    }
    this.draw(outer, target);
    inner.mask = null;
    if (crop !== null) outer.removeChild(mask);
    inner.removeChildren();
  }

  /** Draws `texture` over `target` as a picture of the frame's size, after `map`. */
  drawTexture(
    texture: RenderTexture,
    map: Affine,
    opacity: number,
    crop: PixelBox | null,
    target: RenderTexture | null,
  ): void {
    this.sprite.texture = texture;
    this.drawMapped([this.sprite], map, opacity, crop, target);
  }

  /**
   * Draws `textures` over each other into `target`, each at its opacity, over what is there
   * (`target` is cleared first to `clear`: transparent, or black).
   */
  blend(
    textures: readonly RenderTexture[],
    alphas: readonly number[],
    target: RenderTexture,
    clear: 'transparent' | 'black',
  ): void {
    const sprites = textures.map((texture, i) => {
      const sprite = new Sprite(texture);
      sprite.alpha = alphas[i] ?? 1;
      return sprite;
    });
    if (clear === 'black') this.clearBlack(target);
    else this.clearTransparent(target);
    const stack = new Container({ children: sprites });
    this.draw(stack, target);
    stack.destroy({ children: true });
  }

  /**
   * Mixes two pictures into `target` (cleared transparent first): `(1 − amount)` of `from` plus
   * `amount` of `to`, each premultiplied, so that pictures with transparent parts mix as layers do
   * and two opaque ones are an ordinary cross dissolve.
   */
  mix(from: RenderTexture, to: RenderTexture, amount: number, target: RenderTexture): void {
    const before = new Sprite(from);
    before.alpha = 1 - amount;
    const after = new Sprite(to);
    after.alpha = amount;
    after.blendMode = 'add';
    this.clearTransparent(target);
    const stack = new Container({ children: [before, after] });
    this.draw(stack, target);
    stack.destroy({ children: true });
  }

  /**
   * Passes what is in `target` through `filter`: the picture drawn so far, below whatever is drawn
   * next. A render cannot read the texture it draws to, so the picture goes through a texture of
   * its own and is drawn back over a cleared (opaque black) target, filtered. At an `amount` below
   * 1 the unfiltered picture is drawn back over the filtered one at `1 − amount`, so the filter
   * fades in and out with it (the colour comes back as a dissolve ends).
   */
  filterBelow(target: RenderTexture, filter: Filter, amount = 1): void {
    const copy = this.texture('below');
    this.copier.texture = target;
    this.copier.filters = null;
    this.pixi.render({
      container: this.copyHolder,
      target: copy,
      clear: true,
      clearColor: [0, 0, 0, 0],
    });
    this.copier.texture = copy;
    this.copier.filters = [filter];
    this.pixi.render({ container: this.copyHolder, target, clear: true });
    this.copier.filters = null;
    if (amount < 1) {
      this.copier.alpha = Math.max(0, 1 - amount);
      this.pixi.render({ container: this.copyHolder, target, clear: false });
      this.copier.alpha = 1;
    }
  }

  /**
   * Blurs what is in `target` by `strength` pixels (nothing at 0). Past the edges of the frame the
   * filter reads the edge itself again, so that no dark border comes in from outside.
   */
  blurBelow(target: RenderTexture, strength: number): void {
    if (strength <= 0) return;
    this.blur ??= new BlurFilter({ quality: BLUR_QUALITY });
    this.blur.repeatEdgePixels = true;
    this.blur.strength = strength;
    this.filterBelow(target, this.blur);
  }

  /** Copies `texture` to the canvas. */
  present(texture: RenderTexture): void {
    const out = new Sprite(texture);
    this.pixi.render({ container: out, clear: true });
    out.destroy();
  }

  /** Adds `source` into `sum` at `weight` of its value (the motion blur's average). */
  addInto(source: RenderTexture, sum: RenderTexture, weight: number): void {
    const add = new Sprite(source);
    add.blendMode = 'add';
    add.alpha = weight;
    // The blend mode of the container a render starts from is not applied: the sprite goes in one.
    const adding = new Container({ children: [add] });
    this.pixi.render({ container: adding, target: sum, clear: false });
    adding.destroy({ children: true });
  }

  destroy(): void {
    for (const texture of this.textures.values()) texture.destroy(true);
    this.textures.clear();
    this.blur?.destroy();
    this.outer.destroy({ children: true });
    this.holder.destroy();
    this.empty.destroy();
    this.mask.destroy();
    this.sprite.destroy();
    this.copyHolder.destroy({ children: true });
  }
}
