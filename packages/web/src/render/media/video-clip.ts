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
import { VideoProblem, declareReorder, readVideo, videoFrameAt } from '@ord/core';
import type { VideoTrack } from '@ord/core';
import type { FrameCache, FrameOwner } from './frame-cache.ts';
import { assetBytes } from './asset-bytes.ts';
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

/**
 * WebCodecs' decoder settings for `track`: in software, so that every computer decodes alike; an
 * H.264 stream's reordering declared, which the software decoder needs to give every frame.
 */
export function videoDecoderConfig(track: VideoTrack): VideoDecoderConfig {
  const description = declareReorder(track)?.description ?? track.description;
  return {
    codec: track.info.codecString,
    codedWidth: track.info.width,
    codedHeight: track.info.height,
    hardwareAcceleration: 'prefer-software',
    ...(description === null ? {} : { description: description as Uint8Array<ArrayBuffer> }),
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
  fetch: assetBytes,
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
/** The frames of a step of a decoder that is behind the clock (see `VideoClip.decodeToward`). */
const CATCH_UP_STEP = 6;
/** How long the player may not ask for a frame, ms, before the next one it asks for is a jump and not a step. */
const CATCH_UP_IDLE_MS = 300;
/** How much media time behind the clock, ms, a decoder goes on in steps rather than jumping to the clock's frame. */
const CATCH_UP_MS = 2000;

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
  /** The latest frame the player's decodes reached (a step's last, or the one asked for); null after an exact decode. */
  private head: number | null = null;
  /** When `head` was reached (`performance.now`). */
  private headAt = 0;
  /** When each decoded frame was handed over (a count): the latest one not past the clock is shown. */
  private readonly handedAt = new Map<number, number>();
  private handed = 0;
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
      this.handedAt.set(index, ++this.handed);
      this.cache.add(this, index, this.frameBytes);
      return texture;
    });
    pending.catch(() => this.converting.delete(index));
    this.converting.set(index, pending);
  }

  /**
   * Decodes frame `index` (one decode at a time), handing over it and the frames after it up to
   * `keep` in all; resolves to its texture once it is kept.
   */
  private ensure(index: number, keep = this.ahead): Promise<Texture | null> {
    const known = this.frames.get(index);
    if (known !== undefined) return Promise.resolve(known);
    const run = this.queue.then(async () => {
      const kept = this.frames.get(index);
      if (kept !== undefined) return kept;
      if (this.closed) throw new Error('The video was closed.');
      if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
      if (!this.converting.has(index)) {
        try {
          await this.decoder!.decode(index, keep);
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
   * then the nearest decoded frame before it (its decoding is started, unless the video failed),
   * so that a decode that runs behind the clock shows the video going on, late, and not standing
   * on the frame it was on. Null while nothing can be drawn.
   */
  textureAt(time: number, loop: boolean): Texture | null {
    if (this.track === null) return null;
    const index = this.frameAt(time, loop);
    const frame = this.frames.get(index);
    if (frame !== undefined) {
      this.cache.touch(this, index);
      this.shown = index;
      this.prefetch(index);
      return frame;
    }
    if (this.status === 'ready') this.want(index);
    const earlier = this.latestUpTo(index);
    if (earlier !== null) this.shown = earlier;
    return this.shown === null ? null : (this.frames.get(this.shown) ?? null);
  }

  /**
   * The frame decoded last among those at or before `index`; null when there is none. (Not the
   * highest: a frame kept from an earlier visit, past where the decoder is now, would stand in
   * for every frame the decoder reaches after it.)
   */
  private latestUpTo(index: number): number | null {
    let found: number | null = null;
    let at = 0;
    for (const decoded of this.frames.keys()) {
      const when = this.handedAt.get(decoded) ?? 0;
      if (decoded <= index && when > at) {
        found = decoded;
        at = when;
      }
    }
    return found;
  }

  /**
   * Playing forward, asks for the frames after the decoded ones while a few are still ahead of
   * `index`, so that they come out before the clock reaches them (what is decoded is not decoded
   * again: the decoder goes on from where it stopped). Not while an export holds the video: it
   * asks for exactly the frames it draws (`prepare`), and decoding past them in the background
   * would only compete with those decodes.
   */
  private prefetch(index: number): void {
    if (this.holds > 0 || this.status !== 'ready' || this.wanted !== null || this.track === null)
      return;
    let last = index;
    while (this.frames.has(last + 1)) last++;
    if (last - index >= this.ahead / 2 || last + 1 >= this.track.order.length) return;
    this.want(last + 1);
  }

  /**
   * Decodes for the player towards frame `target`, the clock's. A decoder that is behind the
   * clock (a video it cannot decode as fast as it plays) goes on in steps from the frame it
   * reached, each step's last frame handed over, so that the picture moves on at the pace the
   * decoder has, the frames decoded on the way closed: asked for the clock's frame in one go, it
   * would be further away by the time it is there, and the picture would stand still. Far behind
   * (a seek, a loop), the clock's frame is decoded from its key frame, as for an export.
   */
  private async decodeToward(target: number): Promise<Texture | null> {
    const head = this.head;
    let index = target;
    let keep = this.ahead;
    // Only while the player keeps asking: a frame asked for after a pause is a jump.
    const playing = performance.now() - this.headAt < CATCH_UP_IDLE_MS;
    if (head !== null && playing && head < target && this.track !== null) {
      const behind = target - head;
      const range = Math.ceil(
        (this.track.order.length * CATCH_UP_MS) / (this.track.durationUs / 1000),
      );
      if (behind > CATCH_UP_STEP && behind <= range) {
        index = head + CATCH_UP_STEP;
        keep = 1;
      }
    }
    const texture = await this.ensure(index, keep);
    this.head = index;
    this.headAt = performance.now();
    return texture;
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
      void this.decodeToward(target).then(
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
    // The decoder is where the exact frame is, not where the player's steps were.
    this.head = null;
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
    this.handedAt.delete(index);
  }

  close(): void {
    this.closed = true;
    this.decoder?.close();
    this.decoder = null;
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.handedAt.clear();
    this.cache.drop(this);
  }
}
