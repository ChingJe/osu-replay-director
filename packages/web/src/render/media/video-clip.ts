/**
 * The videos of the library's asset folder as the renderer draws them (the video element): each
 * opened once per window as a `MediaFile` (its index, which says the codec, the size and where
 * and when every frame is, and its bytes, both read by range as far as they are used) and
 * decoded frame by frame by WebCodecs from those places (`track-decoder.ts`), in software, so
 * that a frame's pixels do not depend on the computer's video hardware.
 *
 * The frame shown is a pure function of the element's time (`videoFrameAt`: the last frame whose
 * presentation time is at or before it), so that an export draws the same frame whatever it drew
 * before, seeking back included. Decoded frames become textures at once (the `VideoFrame` is
 * closed) and are kept in the window's budget of decoded frames (`FrameCache`). The player shows
 * the latest frame decoded until the one asked for is there; an export first waits for the
 * frames of the times it draws (`prepare`). After a seek (or a loop) the player stays on the
 * frame it showed until a frame decoded for the new time is there, and the decode for the time
 * before is stopped. A video that cannot be decoded is failed: the player stops asking for it,
 * an export fails naming the file.
 */

import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { declareReorderFor, fromBase64, groupD8Of } from '@ord/core';
import type { Orientation, VideoIndexTrack } from '@ord/core';
import type { DecoderPool, PooledDecoder } from './decoder-pool.ts';
import type { FrameCache, FrameOwner } from './frame-cache.ts';
import { BROWSER_MEDIA_SOURCE, MediaFile } from './media-file.ts';
import { shownSize } from './orient.ts';
import { MIN_STEP, STEP_MS, decodedToShow, goesOn, nextDecode, stepAfter } from './player-frame.ts';
import type { Reached } from './player-frame.ts';
import { TrackDecoder, keyFrameOf } from './track-decoder.ts';
import type { CodecFactory, DecodedFrame } from './track-decoder.ts';
import { workerCodec } from './worker-codec.ts';

/** How the videos of the asset folder are decoded (the browser's by default; tests pass fakes). */
export interface VideoBackend {
  /** The file `sha256` as a window reads it; null when the library does not have it. */
  open(sha256: string): Promise<MediaFile | null>;
  /** Why this computer cannot decode `video`; null when it can. */
  unsupported(video: VideoIndexTrack): Promise<string | null>;
  /** The decoder of `video`. */
  codec(video: VideoIndexTrack): CodecFactory;
  /** The same decoder away from the page's thread, for the player; `codec` when absent or when it cannot start. */
  playerCodec?(video: VideoIndexTrack): CodecFactory;
  /** A frame of `video` as a texture, turned upright as the file's tag asks (the frame is closed). */
  texture(frame: DecodedFrame, video: VideoIndexTrack): Promise<Texture>;
}

/** The reordering an H.264 `video` needs declared, with its configuration record; null for another stream. */
export function videoReorder(video: VideoIndexTrack): ReturnType<typeof declareReorderFor> {
  if (video.codec !== 'h264' || video.description === null) return null;
  return declareReorderFor(fromBase64(video.description), video.reorderDepth);
}

/**
 * WebCodecs' decoder settings for `video`: in software, so that every computer decodes alike; an
 * H.264 stream's reordering declared, which the software decoder needs to give every frame.
 */
export function videoDecoderConfig(video: VideoIndexTrack): VideoDecoderConfig {
  const description =
    videoReorder(video)?.description ??
    (video.description === null ? null : fromBase64(video.description));
  return {
    codec: video.codecString,
    codedWidth: video.codedWidth,
    codedHeight: video.codedHeight,
    hardwareAcceleration: 'prefer-software',
    ...(description === null ? {} : { description: description as Uint8Array<ArrayBuffer> }),
  };
}

const CODEC_NAMES: Readonly<Record<VideoIndexTrack['codec'], string>> = {
  h264: 'H.264',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
};

/** The browser's WebCodecs, reading the library through `ord://media-index/` and `ord://asset/`. */
export const BROWSER_VIDEO_BACKEND: VideoBackend = {
  open: (sha256) => MediaFile.open(sha256, BROWSER_MEDIA_SOURCE),
  async unsupported(video) {
    const name = `${CODEC_NAMES[video.codec]} (${video.codecString})`;
    if (typeof VideoDecoder === 'undefined') return 'Videos cannot be decoded here.';
    try {
      const { supported } = await VideoDecoder.isConfigSupported(videoDecoderConfig(video));
      return supported === true ? null : `This computer cannot decode the video's codec, ${name}.`;
    } catch {
      return `This computer cannot decode the video's codec, ${name}.`;
    }
  },
  codec(video) {
    const config = videoDecoderConfig(video);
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
  playerCodec: (video) => workerCodec(videoDecoderConfig(video)),
  async texture(frame, video) {
    try {
      const bitmap = await createImageBitmap(frame as VideoFrame);
      const source = new ImageSource({
        resource: bitmap,
        alphaMode: 'premultiply-alpha-on-upload',
        scaleMode: 'linear',
        autoGarbageCollect: false,
      });
      if (video.orientation === 0) return new Texture({ source });
      // The picture is stored as it was coded; the texture shows it turned, at the turned size.
      const shown = shownSize(video.orientation as Orientation, bitmap.width, bitmap.height);
      return new Texture({
        source,
        frame: new Rectangle(0, 0, bitmap.width, bitmap.height),
        orig: new Rectangle(0, 0, shown.width, shown.height),
        rotate: groupD8Of(video.orientation as Orientation),
      });
    } finally {
      frame.close();
    }
  },
};

export type VideoStatus = 'loading' | 'ready' | 'missing' | 'failed';

/** The most frames decoded ahead of the one asked for and kept (fewer for large frames). */
const MAX_AHEAD = 8;
/** The fewest frames kept ahead when the budget holds enough for them. */
const MIN_AHEAD = 4;
/** How long the player may not ask for a frame, ms, before the next one it asks for is a jump and not a step. */
const CATCH_UP_IDLE_MS = 300;
/** How far, ms of media time, the clock goes on from one ask to the next; also how far behind it a decoder goes through every frame rather than to a later key frame. */
const CATCH_UP_MS = 2000;
/** How many of the player's last asks are remembered (see `VideoClip.noteAsked`). */
const ASKS = 4;

/**
 * What a video decoder holds per pixel of the coded frame, bytes: the frames it works on and the
 * ones it refers back to. Measured for H.264 decoded in software: closing four decoders of 1080p
 * videos gave back about 140 MB, 34 MB each, 16 bytes per pixel.
 */
export const DECODER_BYTES_PER_PIXEL = 16;

/** One video of the asset folder, loaded once for every element that shows it. */
export class VideoClip implements FrameOwner, PooledDecoder {
  readonly sha256: string;
  status: VideoStatus = 'loading';
  /** Why it could not be loaded or a frame decoded; null unless `failed`. */
  problem: string | null = null;
  /** The video track of the file's index; null until it is loaded. */
  info: VideoIndexTrack | null = null;
  private file: MediaFile | null = null;
  /** Settles when the video is loaded (or could not be). */
  readonly loaded: Promise<void>;
  /** The elements using it, by whether they loop (an export draws the frames of each kind). */
  readonly users = new Map<boolean, number>();
  /** Holds on it that draw nothing (an export's, keeping it loaded). */
  holds = 0;
  /** Made when a frame is first asked for, and closed when the decoders are over their share and this one is idle. */
  private decoder: TrackDecoder | null = null;
  private inWorker = false;
  private workerBroken = false;
  /** The decodes that are running, and when the decoder was last used (`performance.now`). */
  private decoding = 0;
  private usedAt = 0;
  private readonly frames = new Map<number, Texture>();
  private readonly converting = new Map<number, Promise<Texture>>();
  /** The decodes asked for, one after another. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The frame the player wants next while a decode runs (only the latest is kept). */
  private wanted: number | null = null;
  private running: { readonly target: number; readonly stop: AbortController } | null = null;
  private shown: number | null = null;
  /** The latest frame the player's decodes reached (a step's last, or the one asked for); null after an exact decode or a move of the clock. */
  private head: number | null = null;
  private reached: Reached = 'asked';
  private step = MIN_STEP;
  /** When `head` was reached (`performance.now`). */
  private headAt = 0;
  /** When each decoded frame was handed over by the decoder (a count): the latest one not past the clock is shown. */
  private readonly handedAt = new Map<number, number>();
  private handed = 0;
  private readonly asks: number[] = [];
  /** Whether the frame shown is of where the clock was before it was moved. */
  private held = false;
  /** Where the clock was moved to last, and how many frames had been handed over then (a new object at each move). */
  private move = { floor: 0, since: 0 };
  private closed = false;
  private readonly backend: VideoBackend;
  private readonly changed: () => void;
  private readonly cache: FrameCache;
  private readonly pool: DecoderPool;

  constructor(
    sha256: string,
    backend: VideoBackend,
    changed: () => void,
    cache: FrameCache,
    pool: DecoderPool,
  ) {
    this.sha256 = sha256;
    this.backend = backend;
    this.changed = changed;
    this.cache = cache;
    this.pool = pool;
    this.loaded = this.load();
  }

  get decoderBytes(): number {
    const info = this.info;
    return this.decoder === null || info === null
      ? 0
      : info.codedWidth * info.codedHeight * DECODER_BYTES_PER_PIXEL;
  }

  get idleMs(): number {
    return performance.now() - this.usedAt;
  }

  /** Closes the decoder when it is not decoding (nor held by an export); the next frame asked for opens one again. */
  releaseDecoder(): boolean {
    if (this.decoder === null || this.decoding > 0 || this.holds > 0) return false;
    this.decoder.close();
    this.decoder = null;
    return true;
  }

  /** The decoder, opened when it is not (that may close another video's, which has been idle, for room). */
  private decoderOf(): TrackDecoder {
    if (this.decoder === null) {
      const { backend } = this;
      const info = this.info!;
      const { playerCodec } = backend;
      this.inWorker = playerCodec !== undefined && this.holds === 0 && !this.workerBroken;
      this.decoder = new TrackDecoder(
        this.file!.frameSource(),
        videoReorder(info),
        this.inWorker ? playerCodec!(info) : backend.codec(info),
        (index, frame) => this.keep(index, frame),
      );
      this.usedAt = performance.now();
      this.pool.settle();
    }
    return this.decoder;
  }

  /** Decodes frame `index` as `TrackDecoder.decode` does, in the page once a worker could not start. */
  private async decode(index: number, keep: number, signal?: AbortSignal): Promise<void> {
    try {
      await this.decoderOf().decode(index, keep, signal);
    } catch (error) {
      const started = this.decoder?.neverStarted === false;
      if (this.closed || !this.inWorker || started) throw error;
      this.decoder?.close();
      this.decoder = null;
      this.workerBroken = true;
      await this.decoderOf().decode(index, keep, signal);
    }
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
      const file = await this.backend.open(this.sha256);
      if (file === null) {
        this.status = 'missing';
        return;
      }
      const video = file.header.video;
      if (video === null) {
        file.close();
        throw new Error('The file has no video.');
      }
      const unsupported = await this.backend.unsupported(video);
      if (unsupported !== null) {
        file.close();
        throw new Error(unsupported);
      }
      if (this.closed) {
        file.close();
        return;
      }
      this.file = file;
      this.info = video;
      this.pool.add(this);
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

  /**
   * The frame (presentation index) shown `time` ms after the element began; -1 when the page of
   * the index that tells is not kept yet (`warm` fetches it).
   */
  frameAt(time: number, loop: boolean): number {
    return this.file === null ? 0 : this.file.frameAt(time, loop);
  }

  /** Fetches what `frameAt` needs for each of `times`; resolves when it can answer them. */
  async warm(times: readonly number[], loop: boolean): Promise<void> {
    const file = this.file;
    if (file === null) return;
    for (const time of times) await file.warm(time, loop);
  }

  /** The bytes of one decoded frame. */
  private get frameBytes(): number {
    const info = this.info;
    return info === null ? 0 : info.codedWidth * info.codedHeight * 4;
  }

  /** Frames to keep from the one asked for: what a quarter of the budget holds, from 4 (so that playback keeps up at a low limit) up to 8. */
  private get ahead(): number {
    const bytes = this.frameBytes;
    const held = Math.floor(this.cache.budget / Math.max(1, bytes));
    // The floor is at most half of what the budget holds, so that it never fills the cache.
    const floor = Math.min(MIN_AHEAD, Math.floor(held / 2));
    return Math.max(1, Math.min(MAX_AHEAD, Math.max(Math.floor(held / 4), floor)));
  }

  /**
   * A frame handed over by the decoder: made a texture and kept. Frames are counted in the order
   * the decoder gave them, not the order their textures are made in, which varies.
   */
  private keep(index: number, frame: DecodedFrame): void {
    if (this.closed || this.converting.has(index)) {
      frame.close();
      return;
    }
    // Counted as handed over now, kept already or not: it is what the decoder reached.
    this.handedAt.set(index, ++this.handed);
    if (this.frames.has(index)) {
      frame.close();
      return;
    }
    const pending = this.backend.texture(frame, this.info!).then((texture) => {
      this.converting.delete(index);
      if (this.closed) {
        texture.destroy(true);
        return texture;
      }
      this.frames.set(index, texture);
      this.cache.add(this, index, this.frameBytes);
      return texture;
    });
    pending.catch(() => {
      this.converting.delete(index);
      this.handedAt.delete(index);
    });
    this.converting.set(index, pending);
  }

  /**
   * Decodes frame `index` (one decode at a time), handing over it and the frames after it up to
   * `keep` in all; resolves to its texture once it is kept. Rejects when `signal` aborts.
   */
  private ensure(index: number, keep = this.ahead, signal?: AbortSignal): Promise<Texture | null> {
    const known = this.frames.get(index);
    if (known !== undefined) return Promise.resolve(known);
    const run = this.queue.then(async () => {
      signal?.throwIfAborted();
      const kept = this.frames.get(index);
      if (kept !== undefined) return kept;
      if (this.closed) throw new Error('The video was closed.');
      if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
      if (!this.converting.has(index)) {
        try {
          this.decoding++;
          await this.decode(index, keep, signal);
        } catch (error) {
          if (!this.closed && signal?.aborted !== true) this.fail(error);
          throw error;
        } finally {
          this.decoding--;
          this.usedAt = performance.now();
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
    if (this.info === null) return null;
    const index = this.frameAt(time, loop);
    if (index >= 0) this.noteAsked(index);
    if (index < 0) {
      // Its page of the index is on its way: the frame shown stays until it is there.
      if (this.status === 'ready') void this.file!.warm(time, loop).then(this.changed, () => {});
      return this.shown === null ? null : (this.frames.get(this.shown) ?? null);
    }
    const frame = this.frames.get(index);
    if (frame !== undefined) {
      this.cache.touch(this, index);
      this.shown = index;
      this.held = false;
      this.prefetch(index);
      return frame;
    }
    if (this.status === 'ready') this.want(index);
    const next = decodedToShow(
      { shown: this.shown, held: this.held, ...this.move },
      index,
      this.kept(),
    );
    if (next !== null) {
      this.shown = next;
      this.held = false;
    }
    return this.shown === null ? null : (this.frames.get(this.shown) ?? null);
  }

  private *kept(): Iterable<[frame: number, handed: number]> {
    for (const frame of this.frames.keys()) yield [frame, this.handedAt.get(frame) ?? 0];
  }

  private get catchUpRange(): number {
    const info = this.info;
    return info === null ? 0 : Math.ceil((info.frames * CATCH_UP_MS) / (info.durationUs / 1000));
  }

  /**
   * Notes the frame the player asks for. When the clock did not go on there from the last ask (a
   * seek or a loop), the picture stays on the frame it was on until a frame decoded for the new
   * time is there, and the decode for the time before is stopped.
   */
  private noteAsked(index: number): void {
    const range = this.catchUpRange;
    const last = this.asks.at(-1);
    const moved = last === undefined || !goesOn(last, index, range);
    // Two clips that show the file at once ask in turn: if each stopped the other's decode at
    // every frame drawn, neither would ever be shown.
    const inTurn = this.asks.some((asked) => goesOn(asked, index, range));
    this.asks.push(index);
    if (this.asks.length > ASKS) this.asks.shift();
    if (!moved) return;
    this.held = true;
    this.move = { floor: index, since: this.handed };
    this.head = null;
    this.step = MIN_STEP;
    if (!inTurn) this.supersede(index);
  }

  /** Stops the player's decode under way unless it is on the way to frame `index`. */
  private supersede(index: number): void {
    this.wanted = null;
    const running = this.running;
    if (running !== null && !goesOn(running.target, index, this.catchUpRange)) running.stop.abort();
  }

  /**
   * Playing forward, asks for the frames after the decoded ones while a few are still ahead of
   * `index`, so that they come out before the clock reaches them (what is decoded is not decoded
   * again: the decoder goes on from where it stopped). Not while an export holds the video: it
   * asks for exactly the frames it draws (`prepare`), and decoding past them in the background
   * would only compete with those decodes.
   */
  private prefetch(index: number): void {
    if (this.holds > 0 || this.status !== 'ready' || this.wanted !== null || this.info === null)
      return;
    let last = index;
    while (this.frames.has(last + 1)) last++;
    if (last - index >= this.ahead / 2 || last + 1 >= this.info.frames) return;
    this.want(last + 1);
  }

  /**
   * Decodes for the player towards frame `target`, the clock's. A decoder that is behind the
   * clock (a video it cannot decode as fast as it plays, or one that took long to get to the
   * frame of a seek) goes on in steps from the frame it reached (`nextDecode`), so that the picture
   * moves on at the pace the decoder has, the frames decoded on the way closed. Far behind, it
   * goes to the last key frame before the clock when that is ahead of it, which leaves out the
   * frames between. After a seek or a loop, the clock's frame is decoded from its key frame, as
   * for an export.
   */
  private async decodeToward(target: number, signal: AbortSignal): Promise<void> {
    const head = this.head;
    const { move } = this;
    let index = target;
    let reached: Reached = 'asked';
    // Only while the player keeps asking: a frame asked for after a pause is a jump.
    const began = performance.now();
    if (head !== null && began - this.headAt < CATCH_UP_IDLE_MS) {
      const range = this.catchUpRange;
      const lead = Math.ceil((range * STEP_MS) / CATCH_UP_MS);
      const next = nextDecode(
        { head, reached: this.reached, step: this.step },
        target,
        lead,
        this.info!.frames - 1,
      );
      if (next === null) return;
      ({ index, reached } = next);
      if (target - head > range) {
        index = Math.max(index, await keyFrameOf(this.file!.frameSource(), target));
      }
    }
    await this.ensure(index, reached === 'step' ? 1 : this.ahead, signal);
    if (reached === 'step') this.step = stepAfter(this.step, performance.now() - began);
    this.reached = reached;
    // The clock was moved meanwhile: how far this is from it says nothing about being behind.
    this.head = this.move === move ? index : null;
    this.headAt = performance.now();
  }

  /** Starts decoding `index` for the player, or after the decode that runs. */
  private want(index: number): void {
    this.wanted = index;
    if (this.running === null) this.decodeWanted();
  }

  private decodeWanted(): void {
    const target = this.wanted;
    this.wanted = null;
    this.running = null;
    if (target === null || this.closed || this.status !== 'ready') return;
    const stop = new AbortController();
    this.running = { target, stop };
    void this.decodeToward(target, stop.signal).then(
      () => {
        this.changed();
        this.decodeWanted();
      },
      () => {
        if (stop.signal.aborted) {
          this.decodeWanted();
          return;
        }
        this.changed();
        this.running = null;
      },
    );
  }

  /**
   * Decodes the frame of `time` now, so that `textureAt(time, loop)` gives it; rejects (the
   * video failed) when it cannot be decoded.
   */
  async prepare(time: number, loop: boolean): Promise<void> {
    if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
    if (this.file === null) return;
    // The page of the frame can be let go between warming it and asking for the frame: ask again.
    let index = -1;
    for (let tries = 0; index < 0 && tries < 4; tries++) {
      await this.file.warm(time, loop);
      index = this.frameAt(time, loop);
    }
    if (index < 0) throw new Error('The video could not be read.');
    this.supersede(index);
    await this.ensure(index);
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
    this.pool.remove(this);
    this.decoder?.close();
    this.decoder = null;
    this.file?.close();
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.handedAt.clear();
    this.cache.drop(this);
  }
}
