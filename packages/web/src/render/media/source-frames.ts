/**
 * The frames of a video of the library as the studio looks at them outside the preview and the
 * export: thumbnails, the frame at an exact time, and the frame a slipped in point would show.
 * Each `SourceFrames` has its own `MediaFile` and decoders, so what it does never touches the
 * decoding state of the renderer's `VideoClip` (which an export depends on).
 *
 * Two lanes, each with a decoder of its own, so that one does not undo the other's work:
 *
 * - `keyFrameAt` decodes only the key frame at or before a time, as small as asked, for
 *   thumbnails and fast scrubbing. Requests queue in order (a strip of thumbnails is many
 *   requests); each takes an `AbortSignal` of its own.
 * - `exactAt` decodes the frame a time falls in, from its key frame on, and keeps the run going
 *   (stepping on to the next frame decodes one frame). A new request supersedes the one before
 *   it: what is on screen is the last thing asked, so the earlier decode is stopped.
 *
 * Decoded frames become `ImageBitmap`s in a cache of 48 MB, the least recently used going first.
 * The last frame each lane handed out is kept whatever the budget, as it may be on screen; draw a
 * frame as soon as it is given (`paintFrame`) and do not close it.
 */

import { swapsSides } from '@ord/core';
import type { Orientation, VideoIndexTrack } from '@ord/core';
import type { MediaFile } from './media-file.ts';
import { orientTransform, shownSize } from './orient.ts';
import { TrackDecoder } from './track-decoder.ts';
import type { CodecFactory, DecodedFrame } from './track-decoder.ts';
import { BROWSER_VIDEO_BACKEND, videoReorder } from './video-clip.ts';
import type { VideoBackend } from './video-clip.ts';

/** The bytes of decoded frames kept. */
export const SOURCE_FRAME_BUDGET = 48 * 1024 * 1024;

/** The reason a request is stopped when it is superseded or its signal aborts. */
export class SourceFrameCancelled extends Error {
  constructor() {
    super('The frame was no longer wanted.');
  }
}

/** A frame of a video as it was coded, and how its file turns it upright. */
export interface SourceFrame {
  /** The picture as coded (a thumbnail: scaled down); `paintFrame` draws it upright. */
  readonly bitmap: ImageBitmap;
  readonly orientation: Orientation;
  /** Its place in presentation order. */
  readonly index: number;
  /** Whether it is the frame of the time asked for (false: the key frame before it). */
  readonly exact: boolean;
  /** The size it is shown at, with the file's turn applied. */
  readonly width: number;
  readonly height: number;
}

/** What a request may carry. */
export interface FrameRequest {
  /** Stops the request (its promise rejects with the signal's reason). */
  readonly signal?: AbortSignal;
}

/** Makes the bitmap of a decoded frame, scaled so that one side is the size given (tests replace it). */
export type MakeBitmap = (
  frame: DecodedFrame,
  resize: { width: number } | { height: number } | null,
) => Promise<ImageBitmap>;

const browserBitmap: MakeBitmap = (frame, resize) => {
  const picture = frame as VideoFrame;
  if (resize === null) return createImageBitmap(picture);
  // One side given: the other follows, keeping the picture's shape.
  return createImageBitmap(
    picture,
    'width' in resize
      ? { resizeWidth: resize.width, resizeQuality: 'medium' }
      : { resizeHeight: resize.height, resizeQuality: 'medium' },
  );
};

/** The video of `sha256` opened for its frames; a sentence for the user when it cannot be. */
export async function openVideo(
  backend: VideoBackend,
  sha256: string,
): Promise<{ file: MediaFile; video: VideoIndexTrack } | string> {
  let file: MediaFile | null;
  try {
    file = await backend.open(sha256);
  } catch {
    return 'The video could not be read.';
  }
  if (file === null) return 'The video is not in the library.';
  const video = file.header.video;
  if (video === null) {
    file.close();
    return 'The file has no video.';
  }
  const problem = await backend.unsupported(video);
  if (problem !== null) {
    file.close();
    return problem;
  }
  return { file, video };
}

/** One decoder and the queue of what it is asked. */
class Lane {
  private decoder: TrackDecoder | null = null;
  private sink: ((index: number, frame: DecodedFrame) => void) | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  /** The requests not finished, so that closing stops every one of them. */
  private readonly live = new Set<AbortController>();
  /** The latest request, which a superseding one stops. */
  private controller: AbortController | null = null;
  private closed = false;
  /** The frame this lane handed out last: never forgotten while it may be on screen. */
  last: ImageBitmap | null = null;
  private readonly source: SourceFramesParts;

  constructor(source: SourceFramesParts) {
    this.source = source;
  }

  /** The decoder, made when first needed. */
  private get track(): TrackDecoder {
    if (this.closed) throw new SourceFrameCancelled();
    this.decoder ??= new TrackDecoder(
      this.source.file.frameSource(),
      videoReorder(this.source.video),
      this.source.codec,
      (index, frame) => {
        if (this.sink === null) frame.close();
        else this.sink(index, frame);
      },
    );
    return this.decoder;
  }

  /**
   * Runs `work` after what was asked before it; with `supersede`, the work before it that has not
   * finished is stopped. `signal` stops this one.
   */
  run<T>(
    work: (signal: AbortSignal) => Promise<T>,
    options: { supersede: boolean; signal?: AbortSignal | undefined },
  ): Promise<T> {
    if (options.supersede) this.controller?.abort(new SourceFrameCancelled());
    const own = new AbortController();
    this.controller = own;
    this.live.add(own);
    const outside = options.signal;
    const stop = (): void => own.abort(outside?.reason ?? new SourceFrameCancelled());
    if (outside?.aborted) stop();
    outside?.addEventListener('abort', stop);
    const result = this.tail.then(() => {
      own.signal.throwIfAborted();
      return work(own.signal);
    });
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result.finally(() => {
      outside?.removeEventListener('abort', stop);
      this.live.delete(own);
    });
  }

  /** Decodes frame `index` and makes its bitmap. */
  async decode(
    index: number,
    resize: Parameters<MakeBitmap>[1],
    signal: AbortSignal,
  ): Promise<ImageBitmap> {
    let made: Promise<ImageBitmap> | null = null;
    this.sink = (got, frame) => {
      if (got !== index || made !== null) {
        frame.close();
        return;
      }
      made = this.source.makeBitmap(frame, resize).finally(() => frame.close());
    };
    try {
      try {
        await this.track.decode(index, 1, signal);
      } catch (error) {
        // A bitmap made before the decode failed is nobody's: it is closed here.
        (made as Promise<ImageBitmap> | null)?.then(
          (bitmap) => bitmap.close(),
          () => undefined,
        );
        throw error;
      }
      if (made === null) throw new Error(`Frame ${index} of the video was not decoded.`);
      const bitmap = await (made as Promise<ImageBitmap>);
      if (signal.aborted) {
        bitmap.close();
        signal.throwIfAborted();
      }
      return bitmap;
    } finally {
      this.sink = null;
    }
  }

  close(): void {
    this.closed = true;
    for (const controller of this.live) controller.abort(new SourceFrameCancelled());
    this.decoder?.close();
    this.decoder = null;
  }
}

/** What the lanes of one `SourceFrames` share. */
interface SourceFramesParts {
  readonly file: MediaFile;
  readonly video: VideoIndexTrack;
  readonly codec: CodecFactory;
  readonly makeBitmap: MakeBitmap;
}

/** What `SourceFrames.open` may be told. */
export interface SourceFramesOptions {
  readonly backend?: VideoBackend;
  readonly makeBitmap?: MakeBitmap;
  /** The bytes of bitmaps kept; 48 MB by default. */
  readonly budget?: number;
}

export class SourceFrames {
  readonly video: VideoIndexTrack;
  private readonly file: MediaFile;
  private readonly makeBitmap: MakeBitmap;
  private readonly budget: number;
  private readonly keys: Lane;
  private readonly exact: Lane;
  /** The bitmaps kept, the least recently used first. */
  private readonly kept = new Map<string, { bitmap: ImageBitmap; bytes: number }>();
  private used = 0;
  private closed = false;

  private constructor(
    file: MediaFile,
    video: VideoIndexTrack,
    codec: CodecFactory,
    makeBitmap: MakeBitmap,
    budget: number,
  ) {
    this.file = file;
    this.video = video;
    this.makeBitmap = makeBitmap;
    this.budget = budget;
    const parts: SourceFramesParts = { file, video, codec, makeBitmap };
    this.keys = new Lane(parts);
    this.exact = new Lane(parts);
  }

  /** Opens the video `sha256`; a sentence for the user when it cannot be shown. */
  static async open(
    sha256: string,
    options: SourceFramesOptions = {},
  ): Promise<SourceFrames | string> {
    const backend = options.backend ?? BROWSER_VIDEO_BACKEND;
    const opened = await openVideo(backend, sha256);
    if (typeof opened === 'string') return opened;
    return new SourceFrames(
      opened.file,
      opened.video,
      backend.codec(opened.video),
      options.makeBitmap ?? browserBitmap,
      options.budget ?? SOURCE_FRAME_BUDGET,
    );
  }

  /** How long the video plays, ms. */
  get durationMs(): number {
    return this.video.durationUs / 1000;
  }

  /** The size of its pictures with the file's turn applied. */
  get shown(): { width: number; height: number } {
    return { width: this.video.width, height: this.video.height };
  }

  /** The frame (place in presentation order) a time `ms` after the start falls in, as the player finds it. */
  async indexAt(ms: number): Promise<number> {
    await this.file.warm(ms, false);
    return this.file.frameAt(ms, false);
  }

  /** The first frame of the key frame at or before frame `index`: where a decoder starts for it. */
  private async keyOf(index: number): Promise<number> {
    const source = this.file.frameSource();
    const sample = await source.decodeIndexOf(index);
    const { before } = await source.startsAround(sample);
    const [first] = await source.samples(before, before + 1);
    return first === undefined ? index : first.presentation;
  }

  private frame(bitmap: ImageBitmap, index: number, exact: boolean): SourceFrame {
    const orientation = this.video.orientation as Orientation;
    const size = shownSize(orientation, bitmap.width, bitmap.height);
    return { bitmap, orientation, index, exact, ...size };
  }

  /** Looks a bitmap up, marking it as just used. */
  private recall(key: string): ImageBitmap | null {
    const entry = this.kept.get(key);
    if (entry === undefined) return null;
    this.kept.delete(key);
    this.kept.set(key, entry);
    return entry.bitmap;
  }

  /** Keeps `bitmap` under `key` and lets the oldest go past the budget (not those a lane handed out last). */
  private remember(key: string, bitmap: ImageBitmap): void {
    const bytes = bitmap.width * bitmap.height * 4;
    this.kept.set(key, { bitmap, bytes });
    this.used += bytes;
    for (const [other, entry] of this.kept) {
      if (this.used <= this.budget) break;
      if (other === key || entry.bitmap === this.keys.last || entry.bitmap === this.exact.last)
        continue;
      this.kept.delete(other);
      this.used -= entry.bytes;
      entry.bitmap.close();
    }
  }

  /**
   * The key frame at or before the time `ms`, scaled to `height` pixels tall once the file's turn
   * is applied. Requests wait their turn, in order.
   */
  keyFrameAt(ms: number, height: number, request: FrameRequest = {}): Promise<SourceFrame> {
    return this.keys.run(
      async (signal) => {
        const key = await this.keyOf(await this.indexAt(ms));
        signal.throwIfAborted();
        const id = `key:${key}:${height}`;
        let bitmap = this.recall(id);
        if (bitmap === null) {
          // `height` is the shown height: a frame stored on its side is scaled by its width.
          const resize = swapsSides(this.video.orientation as Orientation)
            ? { width: height }
            : { height };
          bitmap = await this.keys.decode(key, resize, signal);
          this.remember(id, bitmap);
        }
        this.keys.last = bitmap;
        return this.frame(bitmap, key, false);
      },
      { supersede: false, signal: request.signal },
    );
  }

  /**
   * The frame the time `ms` falls in, at the size it was coded. A request that comes while an
   * earlier one is still being decoded stops it.
   */
  exactAt(ms: number, request: FrameRequest = {}): Promise<SourceFrame> {
    return this.exact.run(
      async (signal) => {
        const index = await this.indexAt(ms);
        signal.throwIfAborted();
        const id = `exact:${index}`;
        let bitmap = this.recall(id);
        if (bitmap === null) {
          bitmap = await this.exact.decode(index, null, signal);
          this.remember(id, bitmap);
        }
        this.exact.last = bitmap;
        return this.frame(bitmap, index, true);
      },
      { supersede: true, signal: request.signal },
    );
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.keys.close();
    this.exact.close();
    for (const { bitmap } of this.kept.values()) bitmap.close();
    this.kept.clear();
    this.used = 0;
    this.file.close();
  }
}

/**
 * Draws `frame` upright on `canvas`, which takes its size: `scale` times the size the frame is
 * shown at.
 */
export function paintFrame(canvas: HTMLCanvasElement, frame: SourceFrame, scale = 1): void {
  canvas.width = Math.max(1, Math.round(frame.width * scale));
  canvas.height = Math.max(1, Math.round(frame.height * scale));
  const context = canvas.getContext('2d');
  if (context === null) return;
  const [a, b, c, d, e, f] = orientTransform(
    frame.orientation,
    frame.bitmap.width,
    frame.bitmap.height,
  );
  context.setTransform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale);
  context.drawImage(frame.bitmap, 0, 0);
}
