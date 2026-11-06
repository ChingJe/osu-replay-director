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
 * `declareReorder`): the software decoder otherwise drops the first B-frame after the key frame
 * it starts at, and that frame never comes out.
 *
 * Chunks are given their presentation index as their timestamp: a frame that comes out says by
 * that which frame it is. Frames of the window asked for are handed over (`onFrame`, which then
 * owns them); every other frame is closed at once.
 */

import { declareReorder, decodeStarts } from '@ord/core';
import type { DeclaredReorder, VideoTrack } from '@ord/core';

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
}

/** Makes the codec of a track, calling back for each frame out, an error, and a dequeue. */
export type CodecFactory = (callbacks: {
  output(frame: DecodedFrame): void;
  error(error: unknown): void;
  dequeue(): void;
}) => FrameCodec;

/** How many frames past the one asked for are fed at a time. */
const LOOKAHEAD = 4;

export class TrackDecoder {
  private readonly track: VideoTrack;
  private readonly bytes: Uint8Array;
  /** An H.264 stream's reordering as the decoder is told it (`videoDecoderConfig`); null for others. */
  private readonly reorder: DeclaredReorder | null;
  private readonly codec: FrameCodec;
  private readonly onFrame: (index: number, frame: DecodedFrame) => void;
  /** Presentation index of each sample (decode order). */
  private readonly presentationOf: Uint32Array;
  /** The samples a run can start from: key frames, for H.264 only IDR pictures (`decodeStarts`). */
  private readonly starts: Uint8Array;
  /** By sample (decode order): the key frame its group starts at, and the next group's. */
  private readonly groupStart: Uint32Array;
  private readonly groupEnd: Uint32Array;
  /** Where the run started (a key frame) and the next sample to feed; -1 before the first run. */
  private runStart = -1;
  private next = -1;
  /** The frames that came out in this run (presentation indexes). */
  private readonly emitted = new Set<number>();
  /** The frames handed over: from `windowStart`, `windowLength` of them. */
  private windowStart = 0;
  private windowLength = 1;
  private failure: unknown = null;
  private waiters: (() => void)[] = [];
  private closed = false;

  constructor(
    track: VideoTrack,
    bytes: Uint8Array,
    factory: CodecFactory,
    onFrame: (index: number, frame: DecodedFrame) => void,
  ) {
    this.track = track;
    this.bytes = bytes;
    this.reorder = declareReorder(track);
    this.onFrame = onFrame;
    this.presentationOf = new Uint32Array(track.order.length);
    track.order.forEach((sample, index) => {
      this.presentationOf[sample] = index;
    });
    const keys = decodeStarts(track, bytes);
    this.starts = keys;
    const count = keys.length;
    this.groupStart = new Uint32Array(count);
    this.groupEnd = new Uint32Array(count);
    for (let sample = 0, start = 0; sample < count; sample++) {
      if (keys[sample] === 1) start = sample;
      this.groupStart[sample] = start;
    }
    for (let sample = count - 1, end = count; sample >= 0; sample--) {
      this.groupEnd[sample] = end;
      if (keys[sample] === 1) end = sample;
    }
    this.codec = factory({
      output: (frame) => this.output(frame),
      error: (error) => {
        this.failure ??= error;
        this.wake();
      },
      dequeue: () => this.wake(),
    });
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
    this.emitted.add(index);
    const offset = index - this.windowStart;
    if (!this.closed && offset >= 0 && offset < this.windowLength) this.onFrame(index, frame);
    else frame.close();
    this.wake();
  }

  /** The key frame at or before sample `sample` (decode order). */
  private keyBefore(sample: number): number {
    return this.groupStart[sample]!;
  }

  /** The first key frame after sample `sample`, or the number of samples. */
  private keyAfter(sample: number): number {
    return this.groupEnd[sample]!;
  }

  private feed(sample: number): void {
    const { offsets, sizes } = this.track;
    const at = offsets[sample]!;
    const key = this.starts[sample] === 1;
    const data = this.bytes.subarray(at, at + sizes[sample]!);
    this.codec.decode({
      type: key ? 'key' : 'delta',
      timestamp: this.presentationOf[sample]!,
      // A parameter set repeated in a sample overrides the configuration's, so it says the same
      // as it (only a sample that has one is copied).
      data: this.reorder === null ? data : this.reorder.sample(data),
    });
  }

  /**
   * Decodes until frame `index` (presentation order) has come out, handing it and the frames up
   * to `keep - 1` after it to `onFrame` as they come out. Rejects when the decoder fails or the
   * frame never comes out. One call at a time; ask only for a frame not already handed over.
   */
  async decode(index: number, keep: number): Promise<void> {
    if (this.closed) throw new Error('The video was closed.');
    const count = this.track.order.length;
    if (!(index >= 0 && index < count)) throw new RangeError(`No frame ${index} in the video.`);
    this.windowStart = index;
    this.windowLength = Math.max(1, keep);
    const sample = this.track.order[index]!;
    const key = this.keyBefore(sample);
    // Go on with this run when its group is in it (fed already, or starting where the run is),
    // unless the frame came out already.
    const goOn =
      this.next >= 0 && !this.emitted.has(index) && key >= this.runStart && key <= this.next;
    if (!goOn) {
      if (this.next >= 0) this.codec.reset();
      this.codec.configure();
      this.emitted.clear();
      this.runStart = key;
      this.next = key;
    }
    const end = this.keyAfter(sample);
    while (!this.emitted.has(index)) {
      if (this.failure !== null) throw this.failure;
      if (this.codec.decodeQueueSize > 0) {
        await this.progress();
        continue;
      }
      if (this.next < end) {
        const stop = Math.min(end, Math.max(this.next, sample + 1) + LOOKAHEAD);
        while (this.next < stop) this.feed(this.next++);
        await this.progress();
        continue;
      }
      // The whole group is in: what is left comes out now.
      await this.codec.flush();
      if (this.failure !== null) throw this.failure;
      if (!this.emitted.has(index)) {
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
