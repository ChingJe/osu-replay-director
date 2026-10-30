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
 * for and kept while they fit in the window's budget of decoded frames (the least recently used
 * forgotten first): the player shows the latest decoded frame until the one asked for is there
 * (a moment later), while an export first waits for the frames of the times it draws
 * (`prepare`), which are kept whatever the budget until the next frame's, so that every frame of
 * a video is exact. A frame that cannot be decoded makes its picture failed: the player stops
 * asking for it, an export fails naming the file.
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
    // The frame count is final only once the decoder has read all the data.
    await decoder.completed;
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

/** How many bytes of decoded frames a window keeps (those an export is drawing aside). */
const FRAME_BUDGET_BYTES = 384 * 1024 * 1024;

/**
 * The decoded frames of a window's animations, the least recently used first, within a budget of
 * bytes. A frame is never forgotten while it is the one its picture shows or one of the frames
 * an export is drawing (`pinned`): those may go past the budget.
 */
class FrameCache {
  private readonly entries = new Map<string, { picture: Picture; index: number; bytes: number }>();
  private pinned = new Set<string>();
  private used = 0;
  readonly budget: number;

  constructor(budget: number) {
    this.budget = budget;
  }

  /** The bytes of the frames kept. */
  get bytes(): number {
    return this.used;
  }

  /** Marks the frame as just used. */
  touch(picture: Picture, index: number): void {
    const key = frameKey(picture, index);
    const entry = this.entries.get(key);
    if (entry === undefined) return;
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  /** Counts a frame just decoded, then forgets old frames past the budget. */
  add(picture: Picture, index: number, bytes: number): void {
    this.entries.set(frameKey(picture, index), { picture, index, bytes });
    this.used += bytes;
    this.trim();
  }

  /** Keeps exactly these frames whatever the budget, until the next call. */
  pin(frames: readonly { picture: Picture; index: number }[]): void {
    this.pinned = new Set(frames.map(({ picture, index }) => frameKey(picture, index)));
  }

  /** Forgets every frame of `picture` (it is closed). */
  drop(picture: Picture): void {
    for (const [key, entry] of this.entries) {
      if (entry.picture !== picture) continue;
      this.entries.delete(key);
      this.used -= entry.bytes;
    }
  }

  private trim(): void {
    for (const [key, entry] of this.entries) {
      if (this.used <= this.budget) break;
      if (this.pinned.has(key) || entry.picture.shownFrame === entry.index) continue;
      this.entries.delete(key);
      this.used -= entry.bytes;
      entry.picture.forget(entry.index);
    }
  }
}

const pictureIds = new WeakMap<Picture, number>();
let nextPictureId = 0;

function frameKey(picture: Picture, index: number): string {
  let id = pictureIds.get(picture);
  if (id === undefined) {
    id = nextPictureId++;
    pictureIds.set(picture, id);
  }
  return `${id}:${index}`;
}

export type PictureStatus = 'loading' | 'ready' | 'missing' | 'failed';

/** One picture of the asset folder, loaded once for every element that shows it. */
export class Picture {
  readonly sha256: string;
  status: PictureStatus = 'loading';
  /** Why it could not be loaded or a frame decoded; null unless `failed`. */
  problem: string | null = null;
  info: ImageInfo | null = null;
  /** Settles when the picture is loaded (or could not be). */
  readonly loaded: Promise<void>;
  /** The elements (and exports) using it. */
  users = 0;
  private still: Texture | null = null;
  private animation: AnimationFrames | null = null;
  /** Decoded frames by index (which are kept is the cache's). */
  private readonly frames = new Map<number, Texture>();
  private readonly decoding = new Map<number, Promise<Texture>>();
  /** The frame shown last: never forgotten while it may be on screen. */
  private shown: number | null = null;
  private closed = false;
  private readonly changed: () => void;
  private readonly cache: FrameCache;

  constructor(sha256: string, decoder: PictureDecoder, changed: () => void, cache: FrameCache) {
    this.sha256 = sha256;
    this.changed = changed;
    this.cache = cache;
    this.loaded = this.load(decoder);
  }

  /** The frame shown last; null before any. */
  get shownFrame(): number | null {
    return this.shown;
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
      this.fail(error);
    } finally {
      if (!this.closed) this.changed();
    }
  }

  private fail(error: unknown): void {
    this.status = 'failed';
    this.problem = error instanceof Error ? error.message : String(error);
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
   * then the frame shown last (its decoding is started, unless a frame could not be decoded).
   * Null while nothing can be drawn.
   */
  textureAt(time: number): Texture | null {
    if (this.still !== null) return this.still;
    if (this.animation === null) return null;
    const index = this.frameAt(time);
    const frame = this.frames.get(index);
    if (frame !== undefined) {
      this.cache.touch(this, index);
      this.shown = index;
      return frame;
    }
    if (this.status === 'ready') {
      void this.decode(index).then(
        () => this.changed(),
        () => this.changed(),
      );
    }
    return this.shown === null ? null : (this.frames.get(this.shown) ?? null);
  }

  /**
   * Decodes the frame of `time` now, so that `textureAt(time)` gives it; rejects (the picture
   * failed) when it cannot be decoded.
   */
  async prepare(time: number): Promise<void> {
    if (this.animation === null) return;
    if (this.status === 'failed') throw new Error(this.problem ?? 'A frame cannot be decoded.');
    await this.decode(this.frameAt(time));
  }

  private decode(index: number): Promise<Texture> {
    const animation = this.animation!;
    const known = this.frames.get(index);
    if (known !== undefined) return Promise.resolve(known);
    let pending = this.decoding.get(index);
    if (pending === undefined) {
      pending = animation.frame(index).then(
        (texture) => {
          this.decoding.delete(index);
          if (this.closed) {
            texture.destroy(true);
            return texture;
          }
          this.frames.set(index, texture);
          const info = this.info!;
          this.cache.add(this, index, info.width * info.height * 4);
          return texture;
        },
        (error: unknown) => {
          this.decoding.delete(index);
          // Not asked for again: a frame that cannot be decoded will not be next time either.
          if (!this.closed) this.fail(error);
          throw error;
        },
      );
      this.decoding.set(index, pending);
    }
    return pending;
  }

  /** Forgets the decoded frame `index` (the cache's choice). */
  forget(index: number): void {
    this.frames.get(index)?.destroy(true);
    this.frames.delete(index);
  }

  close(): void {
    this.closed = true;
    this.still?.destroy(true);
    this.still = null;
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.cache.drop(this);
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
  private readonly cache: FrameCache;
  /** The names of the files exports load, to name one that cannot be shown. */
  private readonly names = new Map<string, string>();

  constructor(decoder: PictureDecoder = BROWSER_DECODER, budgetBytes = FRAME_BUDGET_BYTES) {
    this.decoder = decoder;
    this.cache = new FrameCache(budgetBytes);
  }

  /** The bytes of decoded frames kept. */
  get frameBytes(): number {
    return this.cache.bytes;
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
      picture = new Picture(
        sha256,
        this.decoder,
        () => {
          for (const listener of this.listeners) listener();
        },
        this.cache,
      );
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
    for (const { asset } of pictures) this.names.set(asset.sha256, asset.name);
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

  /**
   * Decodes the frames every animation in use shows at the elements' times `times`, and keeps
   * them until the next call whatever the budget. Fails with a {@link MissingPicture} (naming the
   * file) when a frame cannot be decoded.
   */
  async prepare(times: readonly number[]): Promise<void> {
    const wanted = [...this.pictures.values()].filter(
      (picture) => picture.status === 'ready' || picture.status === 'failed',
    );
    this.cache.pin(
      wanted.flatMap((picture) => times.map((time) => ({ picture, index: picture.frameAt(time) }))),
    );
    for (const picture of wanted) {
      for (const time of times) {
        try {
          await picture.prepare(time);
        } catch (error) {
          const name = this.names.get(picture.sha256) ?? picture.sha256.slice(0, 12);
          const why = error instanceof Error ? error.message : String(error);
          throw new MissingPicture(`The picture "${name}" of the video cannot be shown: ${why}`);
        }
      }
    }
  }
}

let shared: AssetMedia | null = null;

/** The window's pictures: the one store every element of the window draws from. */
export function windowAssetMedia(): AssetMedia {
  shared ??= new AssetMedia();
  return shared;
}
