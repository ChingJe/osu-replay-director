/**
 * Draws a style pack once, as a picture: a style's thumbnail in the picker. The pack is drawn by
 * the same `PackRenderer` that draws it in a video, into a texture of a WebGL renderer the page
 * makes once and shares, so a thumbnail shows what the pack really draws. A picture is a
 * function of the pack, its options, the values it reads, the theme, the time and the size
 * (`stillKey`): the same request gives the same pixels, and the last 64 are kept.
 *
 * The WebGL renderer is made when first needed. When it cannot start, or its context is lost,
 * the next request makes a new one (a failure is warned about once, until a renderer starts).
 */

import { Container, RenderTexture, WebGLRenderer } from 'pixi.js';
import type { FrameScope } from '@ord/core';
import type { ComponentTheme, OptionValues } from '@ord/core';
import { useSoftwareTextCanvases } from '../text-canvas.ts';
import { windowAssetMedia } from '../media/asset-media.ts';
import { HeldFlags, withoutUnreadableFlags } from '../media/held-flags.ts';
import { mediaMemory } from '../media/media-memory.ts';
import { PackRenderer } from './pack-renderer.ts';
import type { PackRendererInit } from './pack-renderer.ts';
import type { PackSource } from './pack-resources.ts';
import { StillCache, stillKey } from './still-cache.ts';
import type { PackFailure } from './undrawn.ts';

/** The largest picture, pixels. */
export const STILL_MAX = Object.freeze({ width: 3840, height: 2160 });
/** How many pictures are kept. */
const KEPT = 64;

/**
 * The pictures of a still that are not the pack's own (the avatar, the beatmap's background, the
 * library's files; not the flags). `identity` names all `of` can give back and is part of the key of
 * the picture: two requests whose pictures differ must not have the same identity.
 */
export interface StillPictures {
  readonly identity: string;
  readonly of: PackRendererInit['pictures'];
  /** Called once the picture is drawn (or could not be): lets go of what `of` made for it. */
  readonly release?: () => void;
}

export interface StillRequest {
  readonly pack: Readonly<PackSource>;
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  readonly pictures: StillPictures;
  /** Puts the values and the time of the picture in the pack's scope. */
  readonly fill: (scope: FrameScope) => void;
  /**
   * What `fill` puts in, as plain data: the values it reads and the time. Together with the
   * pack, the options, the theme, the pictures' identity and the size it is what the picture is a
   * function of. (A pack without a hash, which only a test makes, is known by its id alone.)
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
    pictures: request.pictures.identity,
    inputs: request.inputs,
    size: request.size,
  });
}

export class StillPack {
  private renderer: WebGLRenderer | null = null;
  /** Whether a failure to start the renderer has been warned about since one last started. */
  private warned = false;
  private readonly cache = new StillCache<ImageBitmap>(KEPT, (bitmap) => bitmap.close(), {
    // The share of the media memory limit: without a cap 64 exports at 3840×2160 (33 MB each)
    // would hold about 2 GB.
    bytes: () => mediaMemory.budget('stills'),
    weigh: (bitmap) => bitmap.width * bitmap.height * 4,
  });
  /** The pictures drawn without their pack, which they keep as long as they are kept. */
  private readonly failures = new WeakMap<ImageBitmap, PackFailure>();
  /** Drawing is one at a time: the renderer is shared. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    // A lower limit lets go of pictures at once, not at the next addition.
    mediaMemory.onChange(() => this.cache.trim());
  }

  /**
   * The one WebGL renderer, made when first needed and again when its context is lost. Drawing is
   * one at a time, so this is never called twice at once.
   */
  private async webgl(): Promise<WebGLRenderer> {
    if (this.renderer !== null) {
      if (!this.renderer.gl.isContextLost()) return this.renderer;
      this.renderer.destroy();
      this.renderer = null;
    }
    useSoftwareTextCanvases();
    const renderer = new WebGLRenderer();
    try {
      await renderer.init({ width: 16, height: 16, antialias: false, backgroundAlpha: 0 });
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        console.warn('The renderer of the style thumbnails could not start.', error);
      }
      try {
        renderer.destroy();
      } catch {
        // It never started: there is nothing to let go of.
      }
      throw error;
    }
    this.warned = false;
    this.renderer = renderer;
    return renderer;
  }

  /**
   * The picture `request` asks for, from the cache when it has been drawn; the caller must not
   * close it (the cache owns it). Throws when the pack cannot be drawn or the size is beyond
   * {@link STILL_MAX}. Pictures are drawn one at a time: when it is a request's turn and `wanted`
   * says it is no longer, nothing is drawn and the result is null (a tile that was replaced while
   * it waited), so that a run of requests that each supersede the last costs one draw.
   */
  async picture(
    request: StillRequest,
    wanted: () => boolean = () => true,
  ): Promise<ImageBitmap | null> {
    const { width, height } = request.size;
    if (!(width >= 1 && height >= 1 && width <= STILL_MAX.width && height <= STILL_MAX.height)) {
      throw new RangeError(`A still picture is from 1×1 to ${STILL_MAX.width}×${STILL_MAX.height}`);
    }
    const key = stillRequestKey(request);
    const kept = this.cache.get(key);
    if (kept !== undefined) return kept;
    const made = this.queue.then(() => {
      if (!wanted()) return null;
      return this.cache.get(key) ?? this.draw(request, key);
    });
    this.queue = made.catch(() => {});
    return made;
  }

  /** Why `picture`, one this gave, shows nothing of its pack; null when it drew. */
  failureOf(picture: ImageBitmap): PackFailure | null {
    return this.failures.get(picture) ?? null;
  }

  /**
   * Draws the picture `request` asks for onto `target` at its top left (see {@link picture}).
   */
  async paint(
    request: StillRequest,
    target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    wanted: () => boolean = () => true,
  ): Promise<void> {
    const picture = await this.picture(request, wanted);
    // The picture is cached either way; whether it is still wanted is the caller's to say again.
    if (picture !== null && wanted()) target.drawImage(picture, 0, 0);
  }

  private async draw(request: StillRequest, key: string): Promise<ImageBitmap> {
    const renderer = await this.webgl();
    const media = windowAssetMedia();
    const flags = new HeldFlags(media);
    const painter = new PackRenderer({
      pack: request.pack,
      options: request.options,
      theme: request.theme,
      pictures: (ref, time) =>
        ref.source === 'flag' ? flags.picture(ref.id) : request.pictures.of(ref, time),
      onReady: () => {},
    });
    const holder = new Container();
    let texture: RenderTexture | null = null;
    try {
      texture = RenderTexture.create({
        width: request.size.width,
        height: request.size.height,
      });
      await painter.ready;
      const { box } = request.pack.manifest;
      painter.resize(box.width, box.height);
      // The pack is scaled to the picture's width: a pixel of the pack is `scale` pixels of the
      // picture, which is what the renderer works the pack's text and blurs out by.
      const scale = request.size.width / box.width;
      painter.layout(scale);
      const paint = (): void =>
        painter.frame((scope) => {
          request.fill(scope);
          withoutUnreadableFlags(scope.values, media);
        }, 0);
      paint();
      if (await flags.settle()) paint();
      holder.scale.set(scale);
      holder.addChild(painter.display);
      renderer.render({ container: holder, target: texture, clear: true });
      const canvas = renderer.extract.canvas({ target: texture }) as HTMLCanvasElement;
      const bitmap = await createImageBitmap(canvas);
      if (painter.failure !== null) this.failures.set(bitmap, painter.failure);
      this.cache.set(key, bitmap);
      return bitmap;
    } finally {
      holder.removeChildren();
      painter.destroy();
      holder.destroy();
      texture?.destroy(true);
      flags.release();
      request.pictures.release?.();
    }
  }
}

let shared: StillPack | null = null;

/** The page's one `StillPack`. */
export function stillPack(): StillPack {
  shared ??= new StillPack();
  return shared;
}
