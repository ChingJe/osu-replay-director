/**
 * Where the ffmpeg encoder gets its frames from: the renderer reads the drawn canvas back in
 * the format the encoder asks for when it can (YUV 4:2:0 made on the GPU), else as `rgba`.
 */

import type { RawFrameFormat, YuvLayout } from '@ord/core';

export interface FrameSource {
  /** The format `read` gives. */
  readonly format: RawFrameFormat['pixelFormat'];
  /**
   * Reads the canvas as drawn now, top row first. The buffer may be reused from the call before
   * last (one frame is sent while the next is read).
   */
  read(canvas: HTMLCanvasElement | OffscreenCanvas, width: number, height: number): ArrayBuffer;
}

/** Makes the source for an encoder that takes YUV frames in `layout` (it may give `rgba` instead). */
export type FrameSourceFactory = (layout: YuvLayout) => FrameSource;
