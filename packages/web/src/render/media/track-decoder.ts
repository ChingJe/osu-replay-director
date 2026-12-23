/**
 * Decoding the frames of a video track (core's `VideoTrack`) one asked-for frame at a time, with
 * one WebCodecs `VideoDecoder` kept between requests.
 *
 * A frame depends on the frames before it back to the key frame that starts its group (decode
 * order, which with B-frames is not presentation order). For H.264 a group starts only at an IDR
 * picture: the other I-frames an MP4 file marks as sync samples (an open group of pictures) are
 * followed by B-frames that refer to the group before, which a run started there would decode
 * without their references, so such I-frames are decoded within the run like any other frame. The decoder is fed from that key frame;
 * a request for a later frame of the same run goes on feeding where the last one stopped, so
 * that playing a video forward decodes each frame once. A frame earlier than what was fed, or
 * beyond a later key frame, starts a new run from its own key frame (`reset`).
 *
 * What the decoder holds back (to put B-frames in order) comes out as more frames are fed: the
 * decoder is fed a few frames past the one asked for, and more while it is idle and that frame
 * has not come out yet; at the end of the group it is flushed, which gives every frame left
 * and costs nothing, since the next frame to feed is a key frame anyway. Each step waits for
 * the decoder to say it did something (a frame out, or a frame taken from its queue), never for
 * a time, so the frame given is the same however fast the computer is.
 *
 * An H.264 stream that does not say how many frames its decoder holds back is told (core's
 * `declareReorderFor`): the software decoder otherwise drops the first B-frame after the key frame
 * it starts at, and that frame never comes out.
 *
 * A call can be given a signal: when it aborts, no more frames are handed over and the call throws
 * once the decoder or the source next reports back, leaving the run as it stands for the next call.
 *
 * Chunks are given their presentation index as their timestamp: a frame that comes out says by
 * that which frame it is. Frames of the window asked for are handed over (`onFrame`, which then
 * owns them); every other frame is closed at once.
 */

import type { DeclaredReorder } from '@ord/core';

/** One sample of the video as the decoder is fed it. */
export interface FedSample {
  /** Whether a decoder can start from it (a key frame; for H.264 an IDR picture). */
  start: boolean;
  /** Its place in presentation order: the timestamp its frame comes out with. */
  presentation: number;
  data: Uint8Array;
}

/**
 * Where the samples of a video are: what the decoder asks for, a part at a time (the table of a
 * long video is read by pages and its bytes by blocks, so each answer may take a wait).
 */
export interface FrameSource {
  /** The number of frames. */
  readonly frames: number;
  /** The sample (place in decode order) of the frame at place `presentation` in presentation order. */
  decodeIndexOf(presentation: number): Promise<number>;
  /** The last sample at or before `sample` a decoder can start from, and the first after it (`frames` when none). */
  startsAround(sample: number): Promise<{ before: number; after: number }>;
  /** The samples from `from` to `to` (excluded), in decode order. */
  samples(from: number, to: number): Promise<FedSample[]>;
}

/** The frame a decoder starts from to get to frame `index`: the key frame that starts its group. */
export async function keyFrameOf(source: FrameSource, index: number): Promise<number> {
  const { before } = await source.startsAround(await source.decodeIndexOf(index));
  const [first] = await source.samples(before, before + 1);
  return first === undefined ? index : first.presentation;
}

/** A decoded frame (WebCodecs' `VideoFrame`, or a fake in tests). */
export interface DecodedFrame {
  /** The chunk's timestamp: the frame's presentation index. */
  readonly timestamp: number;
  close(): void;
}

/** The part of WebCodecs' `VideoDecoder` used, configured for the track by `configure`. */
export interface FrameCodec {
  readonly decodeQueueSize: number;
  configure(): void;
  decode(chunk: { type: 'key' | 'delta'; timestamp: number; data: Uint8Array }): void;
  flush(): Promise<void>;
  reset(): void;
  close(): void;
  /**
   * The frames to hand over from now on: `length` of them from `start`. A codec on another thread
   * closes every other frame there and only tells that it came out (`skipped`).
   */
  window?(start: number, length: number): void;
}

/** Makes the codec of a track, calling back for each frame out, an error, and a dequeue. */
export type CodecFactory = (callbacks: {
  output(frame: DecodedFrame): void;
  /** The frame `index` came out and was closed (see `FrameCodec.window`). */
  skipped(index: number): void;
  error(error: unknown): void;
  dequeue(): void;
}) => FrameCodec;

/** How many frames past the one asked for are fed at a time. */
const LOOKAHEAD = 4;

/** The most samples fed to the decoder at once (a group of pictures may be thousands long). */
const FEED_SAMPLES = 64;

export class TrackDecoder {
  private readonly source: FrameSource;
  /** An H.264 stream's reordering as the decoder is told it (`videoDecoderConfig`); null for others. */
  private readonly reorder: DeclaredReorder | null;
  private readonly codec: FrameCodec;
  private readonly onFrame: (index: number, frame: DecodedFrame) => void;
  /** Where the run started (a key frame) and the next sample to feed; -1 before the first run. */
  private runStart = -1;
  private next = -1;
  /** The frames that came out in this run (presentation indexes). */
  private readonly emitted = new Set<number>();
  /** The frames handed over: from `windowStart`, `windowLength` of them. */
  private windowStart = 0;
  private windowLength = 1;
  /** Whether the frame asked for came out before the codec was told of its window. */
  private missed = false;
  private failure: unknown = null;
  private started = false;
  private waiters: (() => void)[] = [];
  private closed = false;

  constructor(
    source: FrameSource,
    reorder: DeclaredReorder | null,
    factory: CodecFactory,
    onFrame: (index: number, frame: DecodedFrame) => void,
  ) {
    this.source = source;
    this.reorder = reorder;
    this.onFrame = onFrame;
    this.codec = factory({
      output: (frame) => this.output(frame),
      skipped: (index) => {
        this.started = true;
        this.emitted.add(index);
        if (index === this.windowStart && this.windowLength > 0) this.missed = true;
        this.wake();
      },
      error: (error) => {
        this.failure ??= error;
        this.wake();
      },
      dequeue: () => this.wake(),
    });
  }

  /** Whether the codec failed before a frame came out. */
  get neverStarted(): boolean {
    return this.failure !== null && !this.started;
  }

  private wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) wake();
  }

  private progress(): Promise<void> {
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private output(frame: DecodedFrame): void {
    const index = frame.timestamp;
    this.started = true;
    this.emitted.add(index);
    const offset = index - this.windowStart;
    if (!this.closed && offset >= 0 && offset < this.windowLength) this.onFrame(index, frame);
    else frame.close();
    this.wake();
  }

  private setWindow(start: number, length: number): void {
    this.windowStart = start;
    this.windowLength = length;
    this.missed = false;
    this.codec.window?.(start, length);
  }

  private startRun(key: number): void {
    if (this.next >= 0) this.codec.reset();
    this.codec.configure();
    this.emitted.clear();
    this.missed = false;
    this.runStart = key;
    this.next = key;
  }

  private feed(item: FedSample): void {
    this.codec.decode({
      type: item.start ? 'key' : 'delta',
      timestamp: item.presentation,
      // A parameter set repeated in a sample overrides the configuration's, so it says the same
      // as it (only a sample that has one is copied).
      data: this.reorder === null ? item.data : this.reorder.sample(item.data),
    });
  }

  /**
   * Decodes until frame `index` (presentation order) has come out, handing it and the frames up
   * to `keep - 1` after it to `onFrame` as they come out. Rejects when the decoder fails or the
   * frame never comes out. One call at a time; ask only for a frame not already handed over.
   * Throws `signal`'s reason when it aborts.
   */
  async decode(index: number, keep: number, signal?: AbortSignal): Promise<void> {
    if (this.closed) throw new Error('The video was closed.');
    signal?.throwIfAborted();
    const stop = (): void => {
      this.setWindow(0, 0);
      this.wake();
    };
    signal?.addEventListener('abort', stop);
    try {
      await this.decodeFrame(index, keep, signal);
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  private async decodeFrame(index: number, keep: number, signal?: AbortSignal): Promise<void> {
    const count = this.source.frames;
    if (!(index >= 0 && index < count)) throw new RangeError(`No frame ${index} in the video.`);
    const sample = await this.source.decodeIndexOf(index);
    const { before: key, after: end } = await this.source.startsAround(sample);
    if (this.closed) throw new Error('The video was closed.');
    signal?.throwIfAborted();
    // The frames to hand over, set only now: frames of an earlier call that come out while the
    // places above are looked up are not this call's.
    this.setWindow(index, Math.max(1, keep));
    // Go on with this run when its group is in it (fed already, or starting where the run is),
    // unless the frame came out already.
    const goOn =
      this.next >= 0 && !this.emitted.has(index) && key >= this.runStart && key <= this.next;
    if (!goOn) this.startRun(key);
    while (this.missed || !this.emitted.has(index)) {
      signal?.throwIfAborted();
      if (this.failure !== null) throw this.failure;
      if (this.missed) this.startRun(key);
      if (this.codec.decodeQueueSize > 0) {
        await this.progress();
        continue;
      }
      if (this.next < end) {
        // A long group is fed in parts, so that the bytes held are those of the part and the decoder's queue stays short.
        const stop = Math.min(
          end,
          Math.max(this.next, sample + 1) + LOOKAHEAD,
          this.next + FEED_SAMPLES,
        );
        const batch = await this.source.samples(this.next, stop);
        if (this.closed) throw new Error('The video was closed.');
        signal?.throwIfAborted();
        // A worker that broke during the read tells nothing more: there would be no progress to wait for.
        if (this.failure !== null) throw this.failure;
        for (const item of batch) this.feed(item);
        this.next = stop;
        await this.progress();
        continue;
      }
      // The whole group is in: what is left comes out now.
      await this.codec.flush();
      signal?.throwIfAborted();
      if (this.failure !== null) throw this.failure;
      if (!this.missed && !this.emitted.has(index)) {
        throw new Error(`Frame ${index} of the video did not come out of its decoder.`);
      }
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.failure ??= new Error('The video was closed.');
    this.wake();
    try {
      this.codec.close();
    } catch {
      // Closed already (after an error).
    }
  }
}
