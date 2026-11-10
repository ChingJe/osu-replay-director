/**
 * Where the ffmpeg encoder gets its frames from: the renderer reads the drawn canvas back in
 * the format the encoder asks for when it can (YUV 4:2:0 made on the GPU), else as `rgba`.
 * A read is made in two parts so that the GPU can work on later frames meanwhile: `start` asks
 * for the canvas as it is now, `finish` waits for the bytes of the oldest read.
 */

import type { RawFrameFormat, YuvLayout } from '@ord/core';

export interface FrameSource {
  /** The format of the frames. */
  readonly format: RawFrameFormat['pixelFormat'];
  /**
   * How many reads may be started before the oldest is finished: 0 for a source that reads at
   * `start`, else the GPU's frames in the making.
   */
  readonly readAhead: number;
  /** Starts reading the renderer's canvas as drawn now (top row first). */
  start(): void;
  /**
   * Waits for the oldest read to be done and copies its bytes to `into`. Rejects when `signal`
   * is aborted (the export was cancelled) and, with a message for the user, when the GPU fails.
   */
  finish(into: Uint8Array, signal?: AbortSignal): Promise<void>;
  /**
   * Looks once more, with the checks a read has now and then, whether the GPU still reads
   * frames, for the end of an export (no read may be on its way). Rejects with a message for the
   * user when it does not, or when `signal` is aborted.
   */
  verify?(signal?: AbortSignal): Promise<void>;
}

/** Makes the source for an encoder that takes YUV frames in `layout` (it may give `rgba` instead). */
export type FrameSourceFactory = (layout: YuvLayout) => FrameSource;
