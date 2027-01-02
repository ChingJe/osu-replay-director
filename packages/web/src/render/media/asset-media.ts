/**
 * The pictures of the library's asset folder as the renderer draws them (the image
 * elements), and the players' profile pictures (the leaderboard, the player info): each loaded
 * once per window from `ord://asset/<sha256>` (`ord://picture/<sha256>`), read again by core's
 * `probeImage` (its kind, size, frame durations and loop count) and decoded by the browser: a
 * still picture with `createImageBitmap`, an animation (a GIF or WebP of several frames) frame
 * by frame with WebCodecs' `ImageDecoder`, which gives every frame whole (the earlier frames it
 * builds on already applied).
 *
 * The frame an animation shows is a pure function of the element's time (`animationFrameAt`),
 * so that an export draws the same frame whatever it drew before. Frames are decoded when asked
 * for and kept while they fit in the window's budget of decoded frames (the least recently used
 * forgotten first): in the player each clip shows its latest decoded frame until the one asked
 * for is there, while an export first waits for the frames of the times it draws
 * (`prepare`), which are kept whatever the budget until the next frame's, so that every frame of
 * a video is exact. A frame that cannot be decoded makes its picture failed: the player stops
 * asking for it, an export fails naming the file, or goes on without a picture of the website's.
 */

import { ImageSource, Texture } from 'pixi.js';
import { VIDEO_TYPES, animationFrameAt, probeImage } from '@ord/core';
import type { AssetRef, ImageInfo } from '@ord/core';
import { isWebsitePicture, pictureKey, mediaPictureUrl } from './pictures.ts';
import { flagPng, isFlagKey } from './flag-files.ts';
import { DecoderPool } from './decoder-pool.ts';
import { FrameCache } from './frame-cache.ts';
import { mediaMemory } from './media-memory.ts';
import type { FrameOwner } from './frame-cache.ts';
import { BROWSER_VIDEO_BACKEND, VideoClip } from './video-clip.ts';
import type { VideoBackend } from './video-clip.ts';

/** How a picture of the window is decoded (the browser's by default; tests pass fakes). */
export interface PictureDecoder {
  /**
   * The bytes of the picture `key` (a file's SHA-256 in the asset folder, or a profile picture's
   * `pictureKey`); null when there is no such picture.
   */
  fetch(key: string): Promise<Uint8Array | null>;
  /** A still picture (an animation's first frame). */
  still(bytes: Uint8Array, info: Readonly<ImageInfo>, key: string): Promise<Texture>;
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

function bitmapTexture(bitmap: ImageBitmap, mipmaps = false): Texture {
  return new Texture({
    source: new ImageSource({
      resource: bitmap,
      alphaMode: 'premultiply-alpha-on-upload',
      scaleMode: 'linear',
      autoGenerateMipmaps: mipmaps,
      autoGarbageCollect: false,
    }),
  });
}

/** The browser's decoders, reading the pictures through `ord://asset/` and `ord://picture/`. */
const BROWSER_DECODER: PictureDecoder = {
  async fetch(key) {
    if (isFlagKey(key)) return flagPng(key);
    const response = await fetch(mediaPictureUrl(key));
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status} for a picture of the library`);
    return new Uint8Array(await response.arrayBuffer());
  },
  async still(bytes, info, key) {
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[info.type] });
    // A flag is drawn many times smaller than it is kept.
    return bitmapTexture(await createImageBitmap(blob), isFlagKey(key));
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

export type PictureStatus = 'loading' | 'ready' | 'missing' | 'failed';

/** One picture, loaded once for every element that shows it. */
export class Picture implements FrameOwner {
  /** What the window's media keeps it under (see `PictureDecoder.fetch`). */
  readonly key: string;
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
  /** The frame each clip showed last, by clip id: never forgotten while it may be on screen. */
  private readonly shown = new Map<string, number>();
  /** The frame each clip asked for that the budget let go of at once, by clip id: not asked again. */
  private readonly unfit = new Map<string, number>();
  private closed = false;
  private readonly changed: () => void;
  private readonly roomMade: () => void;
  private readonly cache: FrameCache;

  constructor(
    key: string,
    decoder: PictureDecoder,
    changed: () => void,
    roomMade: () => void,
    cache: FrameCache,
  ) {
    this.key = key;
    this.changed = changed;
    this.roomMade = roomMade;
    this.cache = cache;
    this.loaded = this.load(decoder);
  }

  shows(index: number): boolean {
    for (const shown of this.shown.values()) if (shown === index) return true;
    return false;
  }

  /**
   * The next picture shows only the clips `clips` of it: the others' frames may be forgotten. What
   * is drawn for no clip keeps its frame until the picture is closed. Whether a clip left.
   */
  onScreen(clips: ReadonlySet<string>): boolean {
    let left = false;
    for (const clip of this.shown.keys()) {
      if (clip !== '' && !clips.has(clip)) left = this.shown.delete(clip);
    }
    return left;
  }

  private async load(decoder: PictureDecoder): Promise<void> {
    try {
      const bytes = await decoder.fetch(this.key);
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
        const still = await decoder.still(bytes, info, this.key);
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
   * What `clip` draws `time` ms after the element began: the frame of that time once decoded;
   * until then the frame the clip showed last, or the one drawn for no clip (its decoding is
   * started, unless a frame could not be decoded). Null while nothing can be drawn.
   */
  textureAt(time: number, clip = ''): Texture | null {
    if (this.still !== null) return this.still;
    if (this.animation === null) return null;
    const index = this.frameAt(time);
    const frame = this.frames.get(index);
    if (frame !== undefined) {
      this.cache.touch(this, index);
      const before = this.shown.get(clip);
      this.shown.set(clip, index);
      if (before !== undefined && before !== index && !this.shows(before)) this.roomMade();
      return frame;
    }
    if (this.status === 'ready' && this.unfit.get(clip) !== index) {
      this.unfit.delete(clip);
      void this.decode(index).then(
        () => {
          if (this.frames.has(index)) this.changed();
          else if (!this.closed) this.unfit.set(clip, index);
        },
        () => this.changed(),
      );
    }
    const shown = this.shown.get(clip) ?? this.shown.get('');
    return shown === undefined ? null : (this.frames.get(shown) ?? null);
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

  /** Lets each clip ask again for the frame the budget had no room for; whether one had. */
  askAgain(): boolean {
    const had = this.unfit.size > 0;
    this.unfit.clear();
    return had;
  }

  close(): void {
    this.closed = true;
    this.still?.destroy(true);
    this.still = null;
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.shown.clear();
    this.cache.drop(this);
    this.animation?.close();
    this.animation = null;
  }
}

/** A picture or video an export needs is not in the library (or cannot be shown). */
export class MissingPicture extends Error {}

/** What a file an export needs is, in its messages. */
const kindOf = (asset: AssetRef): string =>
  (VIDEO_TYPES as readonly string[]).includes(asset.type) ? 'video' : 'picture';

/** The status of a loaded picture or video as the reason an export cannot show it; null when it can. */
function unusable(asset: AssetRef, media: Picture | VideoClip): string | null {
  if (media.status === 'missing') {
    return `The ${kindOf(asset)} "${asset.name}" is not in the library any more; add it again in the studio.`;
  }
  if (media.status === 'failed') {
    return `The ${kindOf(asset)} "${asset.name}" cannot be shown: ${media.problem ?? 'it cannot be decoded'}`;
  }
  return null;
}

/** One frame a clip shows: the clip, its file, whether it loops it, and the file time. */
export interface MediaNeed {
  readonly clip: string;
  readonly file: string;
  readonly loop: boolean;
  readonly time: number;
}

/**
 * The pictures and videos of one window: each loaded on first use and kept while elements (or an
 * export) use it.
 */
export class AssetMedia {
  private readonly decoder: PictureDecoder;
  private readonly videoBackend: VideoBackend;
  private readonly pictures = new Map<string, Picture>();
  private readonly videos = new Map<string, VideoClip>();
  private readonly listeners = new Set<() => void>();
  private readonly cache: FrameCache;
  private readonly decoders: DecoderPool;
  /** The names of the files exports load, to name one that cannot be shown. */
  private readonly names = new Map<string, string>();

  /**
   * `budgetBytes`: how many bytes of decoded frames to keep (those an export is drawing aside);
   * the frames' share of the media memory limit when not given, as it is now.
   */
  constructor(
    decoder: PictureDecoder = BROWSER_DECODER,
    budgetBytes: number | (() => number) = () => mediaMemory.budget('frames'),
    videoBackend: VideoBackend = BROWSER_VIDEO_BACKEND,
    decoders: DecoderPool = new DecoderPool(),
  ) {
    this.decoder = decoder;
    this.videoBackend = videoBackend;
    this.cache = new FrameCache(budgetBytes);
    this.decoders = decoders;
  }

  /** The bytes of decoded frames kept. */
  get frameBytes(): number {
    return this.cache.bytes;
  }

  /** The bytes the open video decoders hold, by an estimate of each. */
  get decoderBytes(): number {
    return this.decoders.bytes;
  }

  /** How many video decoders are open. */
  get openDecoders(): number {
    return this.decoders.open;
  }

  /** Lets go of frames and of idle decoders while over the budget (it was lowered). */
  trim(): void {
    this.cache.trim();
    this.decoders.settle();
    this.roomMade();
  }

  private readonly roomMade = (): void => {
    let asked = false;
    for (const picture of this.pictures.values()) if (picture.askAgain()) asked = true;
    if (asked) this.changed();
  };

  /**
   * Closes every video decoder that has been idle for `minIdleMs` and is not decoding, whatever the
   * budget; how many were closed.
   * @internal For tests of the memory.
   */
  releaseDecoders(minIdleMs = 0): number {
    return this.decoders.releaseIdle(minIdleMs);
  }

  /** Tells `listener` whenever a file was loaded or a frame decoded; returns its removal. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private readonly changed = (): void => {
    for (const listener of this.listeners) listener();
  };

  /**
   * Tells the subscribers that something drawn from outside the media is ready (a style pack's
   * pictures and fonts, which load once for the window), so that a view paused on a frame draws it again.
   */
  announce(): void {
    this.changed();
  }

  /**
   * The picture `key` (a file's SHA-256, or a profile picture's `pictureKey`), loaded on
   * first use; `release` it when done.
   */
  use(key: string): Picture {
    let picture = this.pictures.get(key);
    if (picture === undefined) {
      picture = new Picture(key, this.decoder, this.changed, this.roomMade, this.cache);
      this.pictures.set(key, picture);
    }
    picture.users++;
    return picture;
  }

  /** The picture `key` when some element or export has it, without becoming a user of it. */
  peek(key: string): Picture | undefined {
    return this.pictures.get(key);
  }

  /** The video `sha256` when some element or export has it, without becoming a user of it. */
  peekVideo(sha256: string): VideoClip | undefined {
    return this.videos.get(sha256);
  }

  /** One user of `picture` is done; a picture nothing uses is forgotten. */
  release(picture: Picture): void {
    picture.users--;
    if (picture.users > 0 || this.pictures.get(picture.key) !== picture) return;
    this.pictures.delete(picture.key);
    picture.close();
    this.roomMade();
  }

  /** Keeps the pictures in use now until the returned function is called, while what draws them is made again. */
  keepPictures(): () => void {
    const kept = [...this.pictures.values()];
    for (const picture of kept) picture.users++;
    return () => {
      for (const picture of kept.splice(0)) this.release(picture);
    };
  }

  /** The video `sha256`, loaded on first use. */
  private video(sha256: string): VideoClip {
    let video = this.videos.get(sha256);
    if (video === undefined) {
      video = new VideoClip(
        sha256,
        this.videoBackend,
        this.changed,
        this.roomMade,
        this.cache,
        this.decoders,
      );
      this.videos.set(sha256, video);
    }
    return video;
  }

  /**
   * The video `sha256`, loaded on first use, for an element that loops it or not (an export
   * decodes the frames each kind of element shows); `releaseVideo` it when done.
   */
  useVideo(sha256: string, loop: boolean): VideoClip {
    const video = this.video(sha256);
    video.users.set(loop, (video.users.get(loop) ?? 0) + 1);
    return video;
  }

  /** One user of `video` (looping it or not) is done; a video nothing uses is forgotten. */
  releaseVideo(video: VideoClip, loop: boolean): void {
    const left = (video.users.get(loop) ?? 0) - 1;
    if (left > 0) video.users.set(loop, left);
    else video.users.delete(loop);
    this.forgetUnused(video);
  }

  private forgetUnused(video: VideoClip): void {
    if (video.userCount > 0 || this.videos.get(video.sha256) !== video) return;
    this.videos.delete(video.sha256);
    video.close();
    this.roomMade();
  }

  /**
   * Loads every picture and video of `assets` for an export, failing with a
   * {@link MissingPicture} (naming the file) when one is not in the library or cannot be
   * decoded. Resolves to what releases them.
   */
  async load(assets: readonly AssetRef[]): Promise<() => void> {
    // A video is held loaded; the frames drawn are those its elements show.
    const used = assets.map((asset): { asset: AssetRef; media: Picture | VideoClip } => {
      if (kindOf(asset) !== 'video') return { asset, media: this.use(asset.sha256) };
      const video = this.video(asset.sha256);
      video.holds++;
      return { asset, media: video };
    });
    for (const { asset } of used) this.names.set(asset.sha256, asset.name);
    const release = () => {
      // The frames the export drew are no longer kept whatever the budget.
      this.cache.pin([]);
      for (const { media } of used) {
        if (media instanceof VideoClip) {
          media.holds--;
          this.forgetUnused(media);
        } else {
          this.release(media);
        }
      }
      this.cache.trim();
      this.roomMade();
    };
    try {
      for (const { asset, media } of used) {
        await media.loaded;
        const problem = unusable(asset, media);
        if (problem !== null) throw new MissingPicture(problem);
      }
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  /**
   * Loads the website's pictures `refs` for an export. A picture no
   * longer kept (the API cache was cleared) or that cannot be decoded is let go of and listed in
   * `lost`: the video is drawn without it, as the preview is without a picture. Resolves to the
   * pictures loaded, and what releases them.
   */
  async loadWebsite<T extends { readonly sha256: string }>(
    refs: readonly T[],
  ): Promise<{ loaded: T[]; lost: T[]; release: () => void }> {
    const used = refs.map((ref) => ({ ref, picture: this.use(pictureKey(ref.sha256)) }));
    const loaded: T[] = [];
    const lost: T[] = [];
    const kept: Picture[] = [];
    for (const { ref, picture } of used) {
      await picture.loaded;
      if (picture.status === 'ready') {
        loaded.push({ ...ref });
        kept.push(picture);
      } else {
        lost.push({ ...ref });
        this.release(picture);
      }
    }
    const release = () => {
      for (const picture of kept) this.release(picture);
    };
    return { loaded, lost, release };
  }

  /**
   * The next picture shows `needs` and nothing else: what each clip shows of a video, and the
   * decoders its clips have, follow from it (see `VideoClip.onScreen`); the frames that clips no
   * longer on screen showed of an animation are let go of.
   */
  onScreen(needs: readonly MediaNeed[]): void {
    let left = false;
    for (const video of this.videos.values()) {
      if (video.onScreen(needs.filter((need) => need.file === video.sha256))) left = true;
    }
    for (const picture of this.pictures.values()) {
      const clips = needs.filter((need) => need.file === picture.key).map((need) => need.clip);
      if (picture.onScreen(new Set(clips))) left = true;
    }
    if (!left) return;
    this.cache.trim();
    this.roomMade();
  }

  /**
   * Decodes the frames the elements show: each need names a file (a picture's or a video's
   * SHA-256), whether the element loops it, and the file time it shows. Only those frames are
   * decoded and kept, until the next call, whatever the budget: a file no element of the frame
   * shows is left alone (decoding a clip nobody sees would be the most of a far seek's time).
   * Fails with a {@link MissingPicture} (naming the file) when a frame cannot be decoded, except
   * one of the website's pictures: the video is drawn without it (see `loadWebsite`).
   */
  async prepare(needs: readonly MediaNeed[]): Promise<void> {
    type Wanted<T> = { owner: T; loop: boolean; time: number };
    const pictures: Wanted<Picture>[] = [];
    const videos: (Wanted<VideoClip> & { clip: string })[] = [];
    for (const need of needs) {
      const picture = this.pictures.get(need.file);
      if (picture !== undefined && (picture.status === 'ready' || picture.status === 'failed')) {
        pictures.push({ owner: picture, loop: need.loop, time: need.time });
      }
      const video = this.videos.get(need.file);
      if (
        video !== undefined &&
        (video.status === 'ready' || video.status === 'failed') &&
        video.users.has(need.loop)
      ) {
        videos.push({ owner: video, loop: need.loop, time: need.time, clip: need.clip });
      }
    }
    // The pages of the videos' indexes that tell which frames the times show.
    await Promise.all(videos.map(({ owner, loop, time }) => owner.warm([time], loop)));
    this.cache.pin([
      ...pictures.map(({ owner, time }) => ({ owner, index: owner.frameAt(time) })),
      ...videos.map(({ owner, loop, time }) => ({ owner, index: owner.frameAt(time, loop) })),
    ]);
    const failed = (sha256: string, kind: string, error: unknown): MissingPicture => {
      const name = this.names.get(sha256) ?? sha256.slice(0, 12);
      const why = error instanceof Error ? error.message : String(error);
      return new MissingPicture(`The ${kind} "${name}" cannot be shown: ${why}`);
    };
    for (const { owner, time } of pictures) {
      try {
        await owner.prepare(time);
      } catch (error) {
        if (isWebsitePicture(owner.key)) continue;
        throw failed(owner.key, 'picture', error);
      }
    }
    // The videos decode on their own decoders, so the files of a frame are decoded side by side.
    await Promise.all(
      videos.map(async ({ owner, loop, time, clip }) => {
        try {
          await owner.prepare(time, loop, clip);
        } catch (error) {
          throw failed(owner.sha256, 'video', error);
        }
      }),
    );
  }
}

let shared: AssetMedia | null = null;

/** The window's pictures and videos: the one store every element of the window draws from. */
export function windowAssetMedia(): AssetMedia {
  if (shared === null) {
    const media = new AssetMedia();
    // A lower limit takes effect at once, not at the next frame decoded.
    mediaMemory.onChange(() => media.trim());
    shared = media;
  }
  return shared;
}
