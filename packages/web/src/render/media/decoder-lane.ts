/** One decoder of a video, for the views of the file that take turns on it (see `VideoClip`). */

import type { PooledDecoder } from './decoder-pool.ts';
import type { DecodedFrame, TrackDecoder } from './track-decoder.ts';
import type { VideoView } from './video-view.ts';

type OnFrame = (index: number, frame: DecodedFrame) => void;

/** What a lane is told by its video. */
export interface LaneVideo {
  /** Opens a decoder in a worker or in the page; may throw when the worker cannot be made. */
  open(inWorker: boolean, onFrame: OnFrame): TrackDecoder;
  /** A decoder was opened. */
  opened(): void;
  /** A worker could not start: the lane went on in the page. */
  workerBroke(): void;
  /** Whether an export holds the video, which keeps its decoder. */
  held(): boolean;
  /** A frame came out, decoded for `view`. */
  frame(index: number, frame: DecodedFrame, view: VideoView): void;
  /** The decoder was closed: the lane is of no more use. */
  closed(lane: DecoderLane): void;
}

export class DecoderLane implements PooledDecoder {
  readonly decoderBytes: number;
  private readonly video: LaneVideo;
  private inWorker: boolean;
  private decoder: TrackDecoder | null = null;
  private jobs = 0;
  private usedAt = performance.now();
  private tail: Promise<unknown> = Promise.resolve();
  /** The view and the frames of the latest decode, and the view of the one before it. */
  private latest: { view: VideoView; from: number; keep: number } | null = null;
  private earlier: VideoView | null = null;
  private retired = false;
  private closed = false;

  constructor(video: LaneVideo, decoderBytes: number, inWorker: boolean) {
    this.video = video;
    this.decoderBytes = decoderBytes;
    this.inWorker = inWorker;
  }

  get idleMs(): number {
    return this.jobs > 0 ? 0 : performance.now() - this.usedAt;
  }

  /** Whether its latest decode was for `view`, so that it stands where that view left it. */
  isWhereLeft(view: VideoView): boolean {
    return this.latest?.view === view;
  }

  /** Runs `job` once those asked for before it are done. */
  run<T>(job: () => Promise<T>): Promise<T> {
    this.jobs++;
    const run = this.tail.then(job).finally(() => {
      this.jobs--;
      this.usedAt = performance.now();
      if (this.retired && this.jobs === 0) this.close();
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  /** Decodes for `view` as `TrackDecoder.decode` does, in the page once a worker could not start (inside `run`). */
  async decode(view: VideoView, index: number, keep: number, signal?: AbortSignal): Promise<void> {
    this.earlier = this.latest?.view ?? null;
    this.latest = { view, from: index, keep };
    try {
      await this.track().decode(index, keep, signal);
    } catch (error) {
      if (this.closed || !this.inWorker || this.decoder?.neverStarted === false) throw error;
      this.decoder?.close();
      this.decoder = null;
      this.inWorker = false;
      this.video.workerBroke();
      await this.track().decode(index, keep, signal);
    }
  }

  private track(): TrackDecoder {
    if (this.closed) throw new Error('The video was closed.');
    if (this.decoder === null) {
      this.decoder = this.video.open(this.inWorker, (index, frame) => this.handOver(index, frame));
      this.video.opened();
    }
    return this.decoder;
  }

  private handOver(index: number, frame: DecodedFrame): void {
    const { view, from, keep } = this.latest!;
    // The last frames of a decode come out after it ended, when the next may be another view's.
    const own = index >= from && index < from + keep;
    this.video.frame(index, frame, own ? view : (this.earlier ?? view));
  }

  releaseDecoder(): boolean {
    if (this.closed || this.jobs > 0 || this.video.held()) return false;
    this.close();
    return true;
  }

  /** Closes it as soon as it is done with what it was asked. */
  retire(): void {
    this.retired = true;
    if (this.jobs === 0) this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.decoder?.close();
    this.decoder = null;
    this.video.closed(this);
  }
}
