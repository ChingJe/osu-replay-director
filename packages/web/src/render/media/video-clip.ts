/**
 * The videos of the library's asset folder as the renderer draws them (the video element): each
 * loaded once per window from `ord://asset/<sha256>`, read again by core's `readVideo` (its
 * codec, size and every frame's place and time) and decoded frame by frame by WebCodecs from
 * those places (`track-decoder.ts`), in software, so that a frame's pixels do not depend on the
 * computer's video hardware.
 *
 * The frame shown is a pure function of the element's time (`videoFrameAt`: the last frame whose
 * presentation time is at or before it), so that an export draws the same frame whatever it drew
 * before, seeking back included. Decoded frames become textures at once (the `VideoFrame` is
 * closed) and are kept in the window's budget of decoded frames (`FrameCache`). The player shows
 * the latest frame decoded until the one asked for is there; an export first waits for the
 * frames of the times it draws (`prepare`). A video that cannot be decoded is failed: the player
 * stops asking for it, an export fails naming the file.
 */

import { ImageSource, Texture } from 'pixi.js';
import { VideoProblem, readVideo, videoFrameAt } from '@ord/core';
import type { VideoTrack } from '@ord/core';
import type { FrameCache, FrameOwner } from './frame-cache.ts';
import { TrackDecoder } from './track-decoder.ts';
import type { CodecFactory, DecodedFrame } from './track-decoder.ts';

/** How the videos of the asset folder are decoded (the browser's by default; tests pass fakes). */
export interface VideoBackend {
  /** The bytes of the file `sha256`; null when the asset folder does not have it. */
  fetch(sha256: string): Promise<Uint8Array | null>;
  /** Why this computer cannot decode `track`; null when it can. */
  unsupported(track: VideoTrack): Promise<string | null>;
  /** The decoder of `track`. */
  codec(track: VideoTrack): CodecFactory;
  /** A frame as a texture (the frame is closed). */
  texture(frame: DecodedFrame): Promise<Texture>;
}

/** WebCodecs' decoder settings for `track`: in software, so that every computer decodes alike. */
export function videoDecoderConfig(track: VideoTrack): VideoDecoderConfig {
  return {
    codec: track.info.codecString,
    codedWidth: track.info.width,
    codedHeight: track.info.height,
    hardwareAcceleration: 'prefer-software',
    ...(track.description === null
      ? {}
      : { description: track.description as Uint8Array<ArrayBuffer> }),
  };
}

const CODEC_NAMES: Readonly<Record<VideoTrack['info']['codec'], string>> = {
  h264: 'H.264',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
};

/** The browser's WebCodecs, reading the asset folder through `ord://asset/`. */
export const BROWSER_VIDEO_BACKEND: VideoBackend = {
  async fetch(sha256) {
    const response = await fetch(`ord://asset/${sha256}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status} for a video of the library`);
    return new Uint8Array(await response.arrayBuffer());
  },
  async unsupported(track) {
    const name = `${CODEC_NAMES[track.info.codec]} (${track.info.codecString})`;
    if (typeof VideoDecoder === 'undefined') return 'Videos cannot be decoded here.';
    try {
      const { supported } = await VideoDecoder.isConfigSupported(videoDecoderConfig(track));
      return supported === true ? null : `This computer cannot decode the video's codec, ${name}.`;
    } catch {
      return `This computer cannot decode the video's codec, ${name}.`;
    }
  },
  codec(track) {
    const config = videoDecoderConfig(track);
    return ({ output, error, dequeue }) => {
      const decoder = new VideoDecoder({ output, error });
      decoder.addEventListener('dequeue', dequeue);
      return {
        get decodeQueueSize() {
          return decoder.decodeQueueSize;
        },
        configure: () => decoder.configure(config),
        decode: (chunk) =>
          decoder.decode(
            new EncodedVideoChunk({ ...chunk, data: chunk.data as Uint8Array<ArrayBuffer> }),
          ),
        flush: () => decoder.flush(),
        reset: () => decoder.reset(),
        close: () => decoder.close(),
      };
    };
  },
  async texture(frame) {
    try {
      const bitmap = await createImageBitmap(frame as VideoFrame);
      return new Texture({
        source: new ImageSource({
          resource: bitmap,
          alphaMode: 'premultiply-alpha-on-upload',
          scaleMode: 'linear',
          autoGarbageCollect: false,
        }),
      });
    } finally {
      frame.close();
    }
  },
};

export type VideoStatus = 'loading' | 'ready' | 'missing' | 'failed';

/** The most frames decoded ahead of the one asked for and kept (fewer for large frames). */
const MAX_AHEAD = 8;

/** One video of the asset folder, loaded once for every element that shows it. */
export class VideoClip implements FrameOwner {
  readonly sha256: string;
  status: VideoStatus = 'loading';
  /** Why it could not be loaded or a frame decoded; null unless `failed`. */
  problem: string | null = null;
  track: VideoTrack | null = null;
  /** Settles when the video is loaded (or could not be). */
  readonly loaded: Promise<void>;
  /** The elements using it, by whether they loop (an export draws the frames of each kind). */
  readonly users = new Map<boolean, number>();
  /** Holds on it that draw nothing (an export's, keeping it loaded). */
  holds = 0;
  private decoder: TrackDecoder | null = null;
  private readonly frames = new Map<number, Texture>();
  private readonly converting = new Map<number, Promise<Texture>>();
  /** The decodes asked for, one after another. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The frame the player wants next while a decode runs (only the latest is kept). */
  private wanted: number | null = null;
  private busy = false;
  private shown: number | null = null;
  private closed = false;
  private readonly backend: VideoBackend;
  private readonly changed: () => void;
  private readonly cache: FrameCache;

  constructor(sha256: string, backend: VideoBackend, changed: () => void, cache: FrameCache) {
    this.sha256 = sha256;
    this.backend = backend;
    this.changed = changed;
    this.cache = cache;
    this.loaded = this.load();
  }

  get shownFrame(): number | null {
    return this.shown;
  }

  /** How many users and holds it has in all. */
  get userCount(): number {
    let count = this.holds;
    for (const users of this.users.values()) count += users;
    return count;
  }

  private async load(): Promise<void> {
    try {
      const bytes = await this.backend.fetch(this.sha256);
      if (bytes === null) {
        this.status = 'missing';
        return;
      }
      let track: VideoTrack;
      try {
        track = readVideo(bytes);
      } catch (error) {
        if (error instanceof VideoProblem) throw new Error(error.message);
        throw error;
      }
      const unsupported = await this.backend.unsupported(track);
      if (unsupported !== null) throw new Error(unsupported);
      if (this.closed) return;
      this.track = track;
      this.decoder = new TrackDecoder(track, bytes, this.backend.codec(track), (index, frame) =>
        this.keep(index, frame),
      );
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

  /** The frame (presentation index) shown `time` ms after the element began. */
  frameAt(time: number, loop: boolean): number {
    const track = this.track;
    if (track === null) return 0;
    return videoFrameAt(track.presented, track.durationUs, loop, time);
  }

  /** The bytes of one decoded frame. */
  private get frameBytes(): number {
    const info = this.track?.info;
    return info === undefined ? 0 : info.width * info.height * 4;
  }

  /** Frames to keep from the one asked for: what a quarter of the budget holds, up to 8. */
  private get ahead(): number {
    const bytes = this.frameBytes;
    return Math.max(1, Math.min(MAX_AHEAD, Math.floor(this.cache.budget / 4 / Math.max(1, bytes))));
  }

  /** A frame handed over by the decoder: made a texture and kept. */
  private keep(index: number, frame: DecodedFrame): void {
    if (this.closed || this.frames.has(index) || this.converting.has(index)) {
      frame.close();
      return;
    }
    const pending = this.backend.texture(frame).then((texture) => {
      this.converting.delete(index);
      if (this.closed) {
        texture.destroy(true);
        return texture;
      }
      this.frames.set(index, texture);
      this.cache.add(this, index, this.frameBytes);
      return texture;
    });
    pending.catch(() => this.converting.delete(index));
    this.converting.set(index, pending);
  }

  /** Decodes frame `index` (one decode at a time); resolves to its texture once it is kept. */
  private ensure(index: number): Promise<Texture | null> {
    const known = this.frames.get(index);
    if (known !== undefined) return Promise.resolve(known);
    const run = this.queue.then(async () => {
      const kept = this.frames.get(index);
      if (kept !== undefined) return kept;
      if (this.closed) throw new Error('The video was closed.');
      if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
      if (!this.converting.has(index)) {
        try {
          await this.decoder!.decode(index, this.ahead);
        } catch (error) {
          if (!this.closed) this.fail(error);
          throw error;
        }
      }
      await this.converting.get(index);
      // Null when the budget let it go at once (only frames not pinned by an export are).
      return this.frames.get(index) ?? null;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * What to draw `time` ms after the element began: the frame of that time once decoded; until
   * then the frame shown last (its decoding is started, unless the video failed). Null while
   * nothing can be drawn.
   */
  textureAt(time: number, loop: boolean): Texture | null {
    if (this.track === null) return null;
    const index = this.frameAt(time, loop);
    const frame = this.frames.get(index);
    if (frame !== undefined) {
      this.cache.touch(this, index);
      this.shown = index;
      return frame;
    }
    if (this.status === 'ready') this.want(index);
    return this.shown === null ? null : (this.frames.get(this.shown) ?? null);
  }

  /** Starts decoding `index` for the player, or after the decode that runs. */
  private want(index: number): void {
    this.wanted = index;
    if (this.busy) return;
    this.busy = true;
    const next = (): void => {
      const target = this.wanted;
      this.wanted = null;
      if (target === null || this.closed || this.status !== 'ready') {
        this.busy = false;
        return;
      }
      void this.ensure(target).then(
        () => {
          this.changed();
          next();
        },
        () => {
          this.changed();
          this.busy = false;
        },
      );
    };
    next();
  }

  /**
   * Decodes the frame of `time` now, so that `textureAt(time, loop)` gives it; rejects (the
   * video failed) when it cannot be decoded.
   */
  async prepare(time: number, loop: boolean): Promise<void> {
    if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
    if (this.track === null) return;
    await this.ensure(this.frameAt(time, loop));
  }

  /** The first frame, decoded (for a thumbnail); null when the video cannot be shown. */
  async firstFrame(): Promise<Texture | null> {
    await this.loaded;
    if (this.status !== 'ready') return null;
    return this.ensure(0).catch(() => null);
  }

  forget(index: number): void {
    this.frames.get(index)?.destroy(true);
    this.frames.delete(index);
  }

  close(): void {
    this.closed = true;
    this.decoder?.close();
    this.decoder = null;
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.cache.drop(this);
  }
}
