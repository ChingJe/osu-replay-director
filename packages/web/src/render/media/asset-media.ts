/**
 * The pictures of the library's asset folder as the renderer draws them (the image and logo
 * elements): each loaded once per window from `ord://asset/<sha256>`, read again by core's
 * `probeImage` (its kind, size, frame durations and loop count) and decoded by the browser: a
 * still picture with `createImageBitmap`, an animation (a GIF or WebP of several frames) frame
 * by frame with WebCodecs' `ImageDecoder`, which gives every frame whole (the earlier frames it
 * builds on already applied).
 *
 * The frame an animation shows is a pure function of the element's time (`animationFrameAt`),
 * so that an export draws the same frame whatever it drew before. Frames are decoded when asked
 * for and kept, a few dozen at a time: the player shows the latest decoded frame until the one
 * asked for is there (a moment later), while an export first waits for the frames of the
 * times it draws (`prepare`), so that every frame of a video is exact.
 */

import { ImageSource, Texture } from 'pixi.js';
import { animationFrameAt, probeImage } from '@ord/core';
import type { AssetRef, ImageInfo } from '@ord/core';

/** How a picture of the asset folder is decoded (the browser's by default; tests pass fakes). */
export interface PictureDecoder {
  /** The bytes of the picture `sha256`; null when the asset folder does not have it. */
  fetch(sha256: string): Promise<Uint8Array | null>;
  /** A still picture (an animation's first frame). */
  still(bytes: Uint8Array, info: Readonly<ImageInfo>): Promise<Texture>;
  /** An animation, whose frames are decoded one at a time. */
  animation(bytes: Uint8Array, info: Readonly<ImageInfo>): Promise<AnimationFrames>;
}

/** The frames of an animation, decoded when asked for. */
export interface AnimationFrames {
  /** How many frames the decoder found. */
  readonly count: number;
  frame(index: number): Promise<Texture>;
  close(): void;
}

const MIME: Readonly<Record<ImageInfo['type'], string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

function bitmapTexture(bitmap: ImageBitmap): Texture {
  return new Texture({
    source: new ImageSource({
      resource: bitmap,
      alphaMode: 'premultiply-alpha-on-upload',
      scaleMode: 'linear',
      autoGarbageCollect: false,
    }),
  });
}

/** The browser's decoders, reading the asset folder through `ord://asset/`. */
const BROWSER_DECODER: PictureDecoder = {
  async fetch(sha256) {
    const response = await fetch(`ord://asset/${sha256}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status} for a picture of the library`);
    return new Uint8Array(await response.arrayBuffer());
  },
  async still(bytes, info) {
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[info.type] });
    return bitmapTexture(await createImageBitmap(blob));
  },
  async animation(bytes, info) {
    const decoder = new ImageDecoder({
      data: bytes as Uint8Array<ArrayBuffer>,
      type: MIME[info.type],
    });
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    return {
      count,
      async frame(index) {
        const { image } = await decoder.decode({ frameIndex: index, completeFramesOnly: true });
        try {
          return bitmapTexture(await createImageBitmap(image));
        } finally {
          image.close();
        }
      },
      close: () => decoder.close(),
    };
  },
};

/** How many decoded frames of one animation are kept. */
const KEPT_FRAMES = 48;

export type PictureStatus = 'loading' | 'ready' | 'missing' | 'failed';

/** One picture of the asset folder, loaded once for every element that shows it. */
export class Picture {
  readonly sha256: string;
  status: PictureStatus = 'loading';
  /** Why it could not be loaded; null unless `failed`. */
  problem: string | null = null;
  info: ImageInfo | null = null;
  /** Settles when the picture is loaded (or could not be). */
  readonly loaded: Promise<void>;
  /** The elements (and exports) using it. */
  users = 0;
  private still: Texture | null = null;
  private animation: AnimationFrames | null = null;
  /** Decoded frames by index, the most recently used last. */
  private readonly frames = new Map<number, Texture>();
  private readonly decoding = new Map<number, Promise<Texture>>();
  /** The frame shown last: never forgotten while it may be on screen. */
  private shown: number | null = null;
  private closed = false;
  private readonly changed: () => void;

  constructor(sha256: string, decoder: PictureDecoder, changed: () => void) {
    this.sha256 = sha256;
    this.changed = changed;
    this.loaded = this.load(decoder);
  }

  private async load(decoder: PictureDecoder): Promise<void> {
    try {
      const bytes = await decoder.fetch(this.sha256);
      if (bytes === null) {
        this.status = 'missing';
        return;
      }
      const probe = probeImage(bytes);
      if (!probe.ok) throw new Error(probe.problem);
      const { info } = probe;
      if (info.frames > 1) {
        const animation = await decoder.animation(bytes, info);
        if (animation.count < 1) throw new Error('The picture has no frames to show.');
        if (this.closed) animation.close();
        else this.animation = animation;
      } else {
        const still = await decoder.still(bytes, info);
        if (this.closed) still.destroy(true);
        else this.still = still;
      }
      this.info = info;
      this.status = 'ready';
    } catch (error) {
      this.status = 'failed';
      this.problem = error instanceof Error ? error.message : String(error);
    } finally {
      if (!this.closed) this.changed();
    }
  }

  /** The frame shown `time` ms after the element began (0 for a still picture). */
  frameAt(time: number): number {
    const info = this.info;
    if (info === null || this.animation === null) return 0;
    const index = animationFrameAt(info.durations, info.plays, time);
    return Math.min(index, this.animation.count - 1);
  }

  /**
   * What to draw `time` ms after the element began: the frame of that time once decoded; until
   * then the frame shown last (its decoding is started). Null while nothing can be drawn.
   */
  textureAt(time: number): Texture | null {
    if (this.still !== null) return this.still;
    if (this.animation === null) return null;
    const index = this.frameAt(time);
    const frame = this.frames.get(index);
    if (frame !== undefined) {
      this.frames.delete(index);
      this.frames.set(index, frame);
      this.shown = index;
      return frame;
    }
    void this.decode(index).then(
      () => this.changed(),
      () => {},
    );
    return this.shown === null ? null : (this.frames.get(this.shown) ?? null);
  }

  /** Decodes the frame of `time` now, so that `textureAt(time)` gives it. */
  async prepare(time: number): Promise<void> {
    if (this.animation !== null) await this.decode(this.frameAt(time));
  }

  private decode(index: number): Promise<Texture> {
    const animation = this.animation!;
    const known = this.frames.get(index);
    if (known !== undefined) return Promise.resolve(known);
    let pending = this.decoding.get(index);
    if (pending === undefined) {
      pending = animation.frame(index).then((texture) => {
        this.decoding.delete(index);
        if (this.closed) {
          texture.destroy(true);
          return texture;
        }
        this.frames.set(index, texture);
        this.forgetOld();
        return texture;
      });
      pending.catch(() => this.decoding.delete(index));
      this.decoding.set(index, pending);
    }
    return pending;
  }

  /** Forgets the least recently used frames past {@link KEPT_FRAMES}, never the one shown. */
  private forgetOld(): void {
    for (const [index, texture] of this.frames) {
      if (this.frames.size <= KEPT_FRAMES) break;
      if (index === this.shown) continue;
      this.frames.delete(index);
      texture.destroy(true);
    }
  }

  close(): void {
    this.closed = true;
    this.still?.destroy(true);
    this.still = null;
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.animation?.close();
    this.animation = null;
  }
}

/** A picture an export needs is not in the library (or cannot be read). */
export class MissingPicture extends Error {}

/**
 * The pictures of one window: each loaded on first use and kept while elements (or an export)
 * use it.
 */
export class AssetMedia {
  private readonly decoder: PictureDecoder;
  private readonly pictures = new Map<string, Picture>();
  private readonly listeners = new Set<() => void>();

  constructor(decoder: PictureDecoder = BROWSER_DECODER) {
    this.decoder = decoder;
  }

  /** Tells `listener` whenever a picture was loaded or a frame decoded; returns its removal. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The picture `sha256`, loaded on first use; `release` it when done. */
  use(sha256: string): Picture {
    let picture = this.pictures.get(sha256);
    if (picture === undefined) {
      picture = new Picture(sha256, this.decoder, () => {
        for (const listener of this.listeners) listener();
      });
      this.pictures.set(sha256, picture);
    }
    picture.users++;
    return picture;
  }

  /** One user of `picture` is done; a picture nothing uses is forgotten. */
  release(picture: Picture): void {
    picture.users--;
    if (picture.users > 0 || this.pictures.get(picture.sha256) !== picture) return;
    this.pictures.delete(picture.sha256);
    picture.close();
  }

  /**
   * Loads every picture of `assets` for an export, failing with a {@link MissingPicture} (naming
   * the file) when one is not in the library or cannot be decoded. Resolves to what releases
   * them.
   */
  async load(assets: readonly AssetRef[]): Promise<() => void> {
    const pictures = assets
      .filter((asset) => asset.type in MIME)
      .map((asset) => ({ asset, picture: this.use(asset.sha256) }));
    const release = () => {
      for (const { picture } of pictures) this.release(picture);
    };
    try {
      for (const { asset, picture } of pictures) {
        await picture.loaded;
        if (picture.status === 'missing') {
          throw new MissingPicture(
            `The picture "${asset.name}" of the video is not in the library any more; add it again in the studio.`,
          );
        }
        if (picture.status === 'failed') {
          throw new MissingPicture(
            `The picture "${asset.name}" of the video cannot be shown: ${picture.problem ?? 'it cannot be decoded'}`,
          );
        }
      }
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  /** Decodes the frames every animation in use shows at the elements' times `times`. */
  async prepare(times: readonly number[]): Promise<void> {
    for (const picture of this.pictures.values()) {
      if (picture.status !== 'ready') continue;
      for (const time of times) await picture.prepare(time);
    }
  }
}

let shared: AssetMedia | null = null;

/** The window's pictures: the one store every element of the window draws from. */
export function windowAssetMedia(): AssetMedia {
  shared ??= new AssetMedia();
  return shared;
}
