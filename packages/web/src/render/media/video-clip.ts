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
 * closed) and are kept in the window's budget of decoded frames (`FrameCache`). An export has one
 * decoder and first waits for the frames of the times it draws (`prepare`). In the player each clip
 * on the screen shows the latest frame decoded for it (`VideoView`), and clips at different places
 * in the file have a decoder each (`DecoderLane`) within the decoders' share of the memory; past it
 * they take turns. A video that cannot be decoded is failed: the player stops asking for it, an
 * export fails naming the file.
 */

import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { declareReorderFor, fromBase64, groupD8Of } from '@ord/core';
import type { Orientation, VideoIndexTrack } from '@ord/core';
import { ClipViews } from './clip-views.ts';
import type { ClipPlace } from './clip-views.ts';
import { DecoderLane } from './decoder-lane.ts';
import type { LaneVideo } from './decoder-lane.ts';
import type { DecoderPool } from './decoder-pool.ts';
import type { FrameCache, FrameOwner } from './frame-cache.ts';
import { BROWSER_MEDIA_SOURCE, MediaFile } from './media-file.ts';
import { shownSize } from './orient.ts';
import { LOOKAHEAD, TrackDecoder, keyFrameOf } from './track-decoder.ts';
import type { CodecFactory, DecodedFrame } from './track-decoder.ts';
import { CATCH_UP_MS, VideoView } from './video-view.ts';
import type { ViewedVideo } from './video-view.ts';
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
/** The fewest frames of a decode that keeps every frame the decoder is fed for it: one it closed would be decoded again from its key frame. */
const WHOLE_RUN = LOOKAHEAD + 1;

/**
 * What a video decoder holds per pixel of the coded frame, bytes: the frames it works on and the
 * ones it refers back to. Measured for H.264 decoded in software: closing four decoders of 1080p
 * videos gave back about 140 MB, 34 MB each, 16 bytes per pixel.
 */
export const DECODER_BYTES_PER_PIXEL = 16;

/** One video of the asset folder, loaded once for every element that shows it. */
export class VideoClip implements FrameOwner, ViewedVideo {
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
  /** What each clip on the screen shows of it. */
  private readonly views = new ClipViews(() => new VideoView(this));
  /** The decoders in use: one, or up to one for each view while the decoders' share has room. */
  private readonly lanes: DecoderLane[] = [];
  /** Those not closed: the ones in use, and any that ends its last decode. */
  private readonly openLanes = new Set<DecoderLane>();
  private workerBroken = false;
  readonly frames = new Map<number, Texture>();
  private readonly converting = new Map<number, Promise<Texture>>();
  private closed = false;
  private readonly backend: VideoBackend;
  readonly changed: () => void;
  private readonly roomMade: () => void;
  private readonly cache: FrameCache;
  private readonly pool: DecoderPool;

  constructor(
    sha256: string,
    backend: VideoBackend,
    changed: () => void,
    roomMade: () => void,
    cache: FrameCache,
    pool: DecoderPool,
  ) {
    this.sha256 = sha256;
    this.backend = backend;
    this.changed = changed;
    this.roomMade = roomMade;
    this.cache = cache;
    this.pool = pool;
    this.loaded = this.load();
  }

  /**
   * The clips the next picture shows of it. A decoder that no place in the file needs is closed;
   * with none of its clips on the screen the video keeps one, for when it is shown again. Whether
   * a clip's view was let go of.
   */
  onScreen(places: readonly ClipPlace[]): boolean {
    const gone = this.views.place(places);
    for (const view of gone) view.close();
    while (this.lanes.length > this.views.count) {
      const [unused] = this.lanes.splice(this.freeLane(), 1);
      unused!.retire();
    }
    return gone.length > 0;
  }

  private usersOf(lane: DecoderLane): number {
    let users = 0;
    for (const view of this.views.all) if (view.lane === lane) users++;
    return users;
  }

  /** The place in `lanes` of one that no view uses; -1 when each has one. */
  private freeLane(): number {
    return this.lanes.findIndex((lane) => this.usersOf(lane) === 0);
  }

  /**
   * The decoder for the next decode of `view`: its own, a free one, a new one while the decoders'
   * share has room, or one it takes turns on.
   */
  private laneOf(view: VideoView): DecoderLane {
    const { lanes, pool } = this;
    // Another file needs the room: the decoders past the first go.
    if (view.lane !== null && lanes.length > 1 && pool.over) view.lane.releaseDecoder();
    if (view.lane !== null && !lanes.includes(view.lane)) view.lane = null;
    if (view.lane !== null && this.usersOf(view.lane) === 1) return view.lane;
    const free = lanes[this.freeLane()];
    if (free !== undefined) return free;
    if (lanes.length === 0 || (this.holds === 0 && pool.makeRoom(this.laneBytes)))
      return this.openLane();
    // Making room may have closed one of them.
    if (view.lane !== null && lanes.includes(view.lane)) return view.lane;
    const least = [...lanes].sort((a, b) => this.usersOf(a) - this.usersOf(b))[0];
    return least ?? this.openLane();
  }

  private get laneBytes(): number {
    const { codedWidth, codedHeight } = this.info!;
    return codedWidth * codedHeight * DECODER_BYTES_PER_PIXEL;
  }

  private openLane(): DecoderLane {
    const info = this.info!;
    const { backend } = this;
    const { playerCodec } = backend;
    const video: LaneVideo = {
      open: (inWorker, onFrame) =>
        new TrackDecoder(
          this.file!.frameSource(),
          videoReorder(info),
          inWorker ? playerCodec!.call(backend, info) : backend.codec(info),
          onFrame,
        ),
      opened: () => this.pool.settle(),
      workerBroke: () => {
        this.workerBroken = true;
      },
      held: () => this.holds > 0,
      frame: (index, frame, view) => this.keep(index, frame, view),
      closed: (lane) => {
        const at = this.lanes.indexOf(lane);
        if (at >= 0) this.lanes.splice(at, 1);
        this.openLanes.delete(lane);
        this.pool.remove(lane);
      },
    };
    const inWorker = playerCodec !== undefined && this.holds === 0 && !this.workerBroken;
    const lane = new DecoderLane(video, this.laneBytes, inWorker);
    this.lanes.push(lane);
    this.openLanes.add(lane);
    this.pool.add(lane);
    return lane;
  }

  turn<T>(view: VideoView, job: (lane: DecoderLane) => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('The video was closed.'));
    const lane = this.laneOf(view);
    view.lane = lane;
    return lane.run(() => job(lane));
  }

  takesTurns(view: VideoView): boolean {
    return view.lane !== null && this.usersOf(view.lane) > 1;
  }

  /** The frame of a clock counts as shown while the budget holds one for each view: it is about to be. */
  shows(index: number): boolean {
    const clocks = this.part > 0;
    for (const view of this.views.all)
      if (view.shown === index || (clocks && view.clock === index)) return true;
    return false;
  }

  awaits(index: number): boolean {
    if (this.sharers === 1) return false;
    const reach = this.ahead + this.reserve;
    for (const view of this.views.all) if (view.comesTo(index, reach)) return true;
    return false;
  }

  get ready(): boolean {
    return this.status === 'ready';
  }

  get lastFrame(): number {
    return this.info === null ? 0 : this.info.frames - 1;
  }

  /**
   * Not while an export holds the video: it asks for exactly the frames it draws (`prepare`), and
   * decoding past them in the background would only compete with those decodes.
   */
  get prefetches(): boolean {
    return this.holds === 0 && this.ready;
  }

  touch(index: number): void {
    this.cache.touch(this, index);
  }

  keyFrameBefore(index: number): Promise<number> {
    return keyFrameOf(this.file!.frameSource(), index);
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

  /** How many views the frames kept are for; an export decodes for one place after another. */
  private get sharers(): number {
    return this.holds > 0 ? 1 : this.views.count;
  }

  /** How many decoded frames the budget holds. */
  private get budgetFrames(): number {
    return Math.floor(this.cache.budget / Math.max(1, this.frameBytes));
  }

  /** How many of them each view may have. */
  private get part(): number {
    return Math.floor(this.budgetFrames / this.sharers);
  }

  /**
   * Frames to keep from the one asked for, up to 8. For one view: what a quarter of the budget
   * holds, from 4 (so that playback keeps up at a low limit). For several: half of each one's part.
   */
  get ahead(): number {
    if (this.sharers > 1)
      return Math.min(MAX_AHEAD, Math.max(Math.floor(this.part / 2), WHOLE_RUN));
    const held = this.budgetFrames;
    // The floor is at most half of what the budget holds, so that it never fills the cache.
    const floor = Math.min(MIN_AHEAD, Math.floor(held / 2));
    return Math.max(1, Math.min(MAX_AHEAD, Math.max(Math.floor(held / 4), floor)));
  }

  get reserve(): number {
    const half = this.ahead / 2;
    return this.sharers === 1 ? half : Math.max(1, Math.min(half, this.part - this.ahead));
  }

  /** Whether the budget holds, for each of several views, the frame shown and a run ahead of it. */
  get keepsRuns(): boolean {
    return this.sharers === 1 || this.part > WHOLE_RUN;
  }

  /** A frame handed over by a decoder for `view`: made a texture and kept. */
  private keep(index: number, frame: DecodedFrame, view: VideoView): void {
    if (this.closed) {
      frame.close();
      return;
    }
    // Counted, kept already or not: it is what the decoder reached.
    view.handedOver(index);
    if (this.frames.has(index) || this.converting.has(index)) {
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
      for (const each of this.views.all) each.forget(index);
    });
    this.converting.set(index, pending);
  }

  /**
   * Decodes frame `index` for `view` in its turn, handing over it and the frames after it up to
   * `keep` in all; resolves to its texture once it is kept. Rejects when `signal` aborts.
   */
  async decodeOn(
    lane: DecoderLane,
    view: VideoView,
    index: number,
    keep: number,
    signal?: AbortSignal,
  ): Promise<Texture | null> {
    signal?.throwIfAborted();
    if (view.has(index)) return this.frames.get(index)!;
    if (this.closed) throw new Error('The video was closed.');
    if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
    if (!this.converting.has(index)) {
      try {
        await lane.decode(view, index, keep, signal);
      } catch (error) {
        if (!this.closed && signal?.aborted !== true) this.fail(error);
        throw error;
      }
    }
    await this.converting.get(index);
    // Null when the budget let it go at once (only frames not pinned by an export are).
    return this.frames.get(index) ?? null;
  }

  /** Decodes frame `index` itself for `view`, unless it is kept. */
  private async ensure(view: VideoView, index: number): Promise<Texture | null> {
    const known = this.frames.get(index);
    if (known !== undefined) return known;
    return this.turn(
      view,
      async (lane) =>
        this.frames.get(index) ?? (await this.decodeOn(lane, view, index, this.ahead)),
    );
  }

  /**
   * What to draw of `clip` (one `onScreen` was told of; the others share a view) `time` ms after
   * the element began (see `VideoView.textureAt`). Null while nothing can be drawn.
   */
  textureAt(time: number, loop: boolean, clip = ''): Texture | null {
    if (this.info === null) return null;
    const view = this.views.of(clip);
    const index = this.frameAt(time, loop);
    if (index >= 0) {
      const before = view.shown;
      const texture = view.textureAt(index);
      if (before !== null && view.shown !== before && !this.shows(before)) this.roomMade();
      return texture;
    }
    // Its page of the index is on its way: the frame shown stays until it is there.
    if (this.status === 'ready') void this.file!.warm(time, loop).then(this.changed, () => {});
    return view.shownTexture;
  }

  get catchUpRange(): number {
    const info = this.info;
    return info === null ? 0 : Math.ceil((info.frames * CATCH_UP_MS) / (info.durationUs / 1000));
  }

  /**
   * Decodes the frame of `time` for `clip` now, so that `textureAt` gives it; rejects (the video
   * failed) when it cannot be decoded.
   */
  async prepare(time: number, loop: boolean, clip: string): Promise<void> {
    if (this.status === 'failed') throw new Error(this.problem ?? 'The video cannot be decoded.');
    if (this.file === null) return;
    // The page of the frame can be let go between warming it and asking for the frame: ask again.
    let index = -1;
    for (let tries = 0; index < 0 && tries < 4; tries++) {
      await this.file.warm(time, loop);
      index = this.frameAt(time, loop);
    }
    if (index < 0) throw new Error('The video could not be read.');
    const view = this.views.of(clip);
    view.supersede(index);
    await this.ensure(view, index);
    // The decoder is where the exact frame is, not where the player's steps were.
    view.lostHead();
  }

  /** The first frame, decoded (for a thumbnail); null when the video cannot be shown. */
  async firstFrame(): Promise<Texture | null> {
    await this.loaded;
    if (this.status !== 'ready') return null;
    return this.ensure(this.views.of(''), 0).catch(() => null);
  }

  forget(index: number): void {
    this.frames.get(index)?.destroy(true);
    this.frames.delete(index);
    for (const view of this.views.all) view.forget(index);
  }

  close(): void {
    this.closed = true;
    for (const lane of this.openLanes) lane.close();
    this.file?.close();
    for (const texture of this.frames.values()) texture.destroy(true);
    this.frames.clear();
    this.cache.drop(this);
  }
}
