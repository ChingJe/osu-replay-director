/**
 * Draws a style pack once, as a picture: a style's thumbnail in the picker. The pack is drawn by
 * the same `PackRenderer` that draws it in a video, into a texture of a WebGL renderer the page
 * makes once and shares, so a thumbnail shows what the pack really draws. A picture is a
 * function of the pack, its options, the values it reads, the theme, the time and the size
 * (`stillKey`): the same request gives the same pixels, and the last 64 are kept.
 */

import { Container, RenderTexture, WebGLRenderer } from 'pixi.js';
import type { FrameScope } from '@ord/core';
import type { ComponentTheme, OptionValues } from '@ord/core';
import { useSoftwareTextCanvases } from '../text-canvas.ts';
import { PackRenderer } from './pack-renderer.ts';
import type { PackRendererInit } from './pack-renderer.ts';
import type { PackSource } from './pack-resources.ts';
import { StillCache, stillKey } from './still-cache.ts';

/** The largest picture, pixels. */
export const STILL_MAX = Object.freeze({ width: 3840, height: 2160 });
/** How many pictures are kept. */
const KEPT = 64;

export interface StillRequest {
  readonly pack: Readonly<PackSource>;
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  /** The pictures that are not the pack's own (the avatar, the beatmap's background). */
  readonly pictures: PackRendererInit['pictures'];
  /** Puts the values and the time of the picture in the pack's scope. */
  readonly fill: (scope: FrameScope) => void;
  /**
   * What `fill` puts in, as plain data: the values it reads and the time. Together with the
   * pack, the options, the theme and the size it is what the picture is a function of.
   */
  readonly inputs: unknown;
  /** The picture's size, pixels; the pack's box is scaled to the width. */
  readonly size: { readonly width: number; readonly height: number };
}

/** What the picture is a function of (the key of the cache). */
export function stillRequestKey(request: StillRequest): string {
  return stillKey({
    pack: request.pack.manifest.id,
    sha256: request.pack.sha256,
    options: request.options,
    theme: request.theme,
    inputs: request.inputs,
    size: request.size,
  });
}

export class StillPack {
  private renderer: Promise<WebGLRenderer> | null = null;
  private readonly cache = new StillCache<ImageBitmap>(KEPT, (bitmap) => bitmap.close());
  /** Drawing is one at a time: the renderer is shared. */
  private queue: Promise<unknown> = Promise.resolve();

  /** The one WebGL renderer, made when first needed. */
  private webgl(): Promise<WebGLRenderer> {
    this.renderer ??= (async () => {
      useSoftwareTextCanvases();
      const renderer = new WebGLRenderer();
      await renderer.init({
        width: 16,
        height: 16,
        antialias: false,
        backgroundAlpha: 0,
      });
      return renderer;
    })();
    return this.renderer;
  }

  /**
   * Draws the picture `request` asks for onto `target` at its top left, from the cache when it
   * has been drawn. Throws when the pack cannot be drawn or the size is beyond {@link STILL_MAX}.
   */
  async paint(request: StillRequest, target: CanvasRenderingContext2D): Promise<void> {
    const { width, height } = request.size;
    if (!(width >= 1 && height >= 1 && width <= STILL_MAX.width && height <= STILL_MAX.height)) {
      throw new RangeError(`A still picture is from 1×1 to ${STILL_MAX.width}×${STILL_MAX.height}`);
    }
    const key = stillRequestKey(request);
    const kept = this.cache.get(key);
    if (kept !== undefined) {
      target.drawImage(kept, 0, 0);
      return;
    }
    const made = this.queue.then(() => this.cache.get(key) ?? this.draw(request, key));
    this.queue = made.catch(() => {});
    target.drawImage(await made, 0, 0);
  }

  private async draw(request: StillRequest, key: string): Promise<ImageBitmap> {
    const renderer = await this.webgl();
    const painter = new PackRenderer({
      pack: request.pack,
      options: request.options,
      theme: request.theme,
      pictures: request.pictures,
      onReady: () => {},
    });
    const holder = new Container();
    const texture = RenderTexture.create({
      width: request.size.width,
      height: request.size.height,
    });
    try {
      await painter.ready;
      const { box } = request.pack.manifest;
      painter.resize(box.width, box.height);
      painter.layout({ height: request.size.height }, 1);
      painter.frame(request.fill, 0);
      holder.scale.set(request.size.width / box.width);
      holder.addChild(painter.display);
      renderer.render({ container: holder, target: texture, clear: true });
      const canvas = renderer.extract.canvas({ target: texture }) as HTMLCanvasElement;
      const bitmap = await createImageBitmap(canvas);
      this.cache.set(key, bitmap);
      return bitmap;
    } finally {
      holder.removeChildren();
      painter.destroy();
      holder.destroy();
      texture.destroy(true);
    }
  }
}

let shared: StillPack | null = null;

/** The page's one `StillPack`. */
export function stillPack(): StillPack {
  shared ??= new StillPack();
  return shared;
}
