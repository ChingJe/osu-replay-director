/**
 * The two ways an export is encoded, behind one interface so that the export runner does not
 * care which: the built-in encoder (WebCodecs video and Opus audio, muxed into MP4 here and
 * written by the main process at byte positions) and ffmpeg (raw frames and float PCM handed to
 * the user's ffmpeg in the main process).
 *
 * Order of calls: `addAudio` for each block of the normalised mix in order, `endAudio` once, then
 * `addFrame` for every frame in order, then `finish`; `cancel` at any time. Back-pressure: `addFrame` resolves when the
 * encoder can take the next frame (WebCodecs: its queue is under 4 frames; ffmpeg: the main
 * process took the bytes), so memory stays bounded however fast frames are drawn.
 *
 * Muxer: `mp4-muxer` (MIT), version pinned; `fastStart: false` (the index goes at the end, so
 * nothing is held in memory) and a stream target whose chunks go to `exportWorker.writeFile`.
 */

import type { ExportJob, RawFrameFormat } from '@ord/core';
import type { Pcm } from '../audio/mix-types.ts';
import type { FrameSourceFactory } from '../frame-source.ts';
import { createRawFrameEncoder, type RawFrameEncoderOptions } from './raw-frame-encoder.ts';
import { createWebCodecsEncoder } from './webcodecs-encoder.ts';
import type { WebCodecsOptions } from './webcodecs-encoder.ts';

/** The calls of the `exportWorker.*` channels an encoder uses (the bridge, or a fake in tests). */
export interface ExportSink {
  writeFile(position: number, data: ArrayBuffer): Promise<void>;
  writeAudio(position: number, data: ArrayBuffer): Promise<void>;
  /** `threads`: the encoder's thread count, 0 for ffmpeg's own choice. */
  startFfmpeg(format: RawFrameFormat, threads: number): Promise<void>;
  /** Empties the output file: the built-in encoder's next attempt writes it again from byte 0. */
  restartFile(): Promise<void>;
  /**
   * Hands whole frames over and resolves once ffmpeg has taken them; the bytes are the sink's
   * until then (the buffer may be detached), and the answer is a buffer of the same size to
   * use again.
   */
  writeFrames(data: ArrayBuffer): Promise<ArrayBuffer>;
}

export interface ExportEncoder {
  /**
   * The next block of the mixed audio (48 kHz stereo, any length): called as often as there are
   * blocks, in order, before `endAudio`.
   */
  addAudio(block: Pcm): Promise<void>;
  /** The audio is all given: called once, after the last block and before the first frame. */
  endAudio(): Promise<void>;
  /**
   * Frame `index` (0, 1, 2, … without gaps), drawn on `canvas` at the video's size. The canvas is
   * read before the promise resolves; it may be drawn on again afterwards.
   */
  addFrame(canvas: HTMLCanvasElement | OffscreenCanvas, index: number): Promise<void>;
  /** Flushes and closes the file (the main process names it on `exportWorker.finish`). */
  finish(): Promise<void>;
  /** Stops at once; the main process deletes the partial file. */
  cancel(): void;
  /**
   * After `cancel`: resolves once nothing the encoder started is still on its way to the main
   * process (a write), so that the file can be emptied for another attempt. Absent when the
   * encoder starts nothing the main process must wait for.
   */
  settled?(): Promise<void>;
}

/**
 * The encoder for `job.video.encoder`: WebCodecs (with `mp4-muxer`) or ffmpeg (raw
 * frames read back from the canvas, by the source `makeSource` makes, tuned by `options`; the
 * built-in encoder is tuned by `webcodecs`).
 * Rejects with an error whose
 * message is for the user when the configuration is not supported.
 */
export async function createExportEncoder(
  job: ExportJob,
  sink: ExportSink,
  makeSource?: FrameSourceFactory,
  options?: RawFrameEncoderOptions,
  webcodecs?: WebCodecsOptions,
): Promise<ExportEncoder> {
  if (job.video.encoder.kind === 'webcodecs') {
    return createWebCodecsEncoder(job, sink, undefined, webcodecs);
  }
  if (!makeSource) throw new Error('The ffmpeg encoder needs a source of frames.');
  return createRawFrameEncoder(job, sink, makeSource, options);
}
