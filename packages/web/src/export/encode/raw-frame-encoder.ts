/**
 * The ffmpeg encoder's side in the render window: the mix goes to the main process as 32-bit
 * float little-endian interleaved stereo (a temporary file ffmpeg reads), then ffmpeg is started
 * and each frame is read back from the canvas as `rgba` (top row first) and sent on. One frame
 * is on its way to the main process while the next is drawn; `addFrame` waits for the one
 * before, so ffmpeg's pace holds the drawing back.
 */

import type { ExportJob, RawFrameFormat } from '@ord/core';
import { EXPORT_SAMPLE_RATE } from '@ord/core';
import { IpcCallError } from '../../ipc.ts';
import type { Pcm } from '../audio/mix-types.ts';
import { createProfiler } from '../export-profile.ts';
import type { ExportProfiler } from '../export-profile.ts';
import type { ExportEncoder, ExportSink } from './video-encoder.ts';

/**
 * Reads the canvas as `rgba`, top row first: `width × height × 4` bytes. The buffer may be
 * reused from the call before last (one frame is sent while the next is read).
 */
export type ReadPixels = (
  canvas: HTMLCanvasElement | OffscreenCanvas,
  width: number,
  height: number,
) => ArrayBuffer;

/** The audio goes to the main process in pieces of this size. */
const AUDIO_WRITE_BYTES = 4 * 1024 * 1024;

/** Draws the canvas onto a 2D canvas of the same size and reads that (any kind of canvas works). */
function canvasPixelReader(): ReadPixels {
  let reader: OffscreenCanvasRenderingContext2D | null = null;
  return (canvas, width, height) => {
    if (!reader || reader.canvas.width !== width || reader.canvas.height !== height) {
      reader = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
      if (!reader) throw new Error('A 2D canvas is not available to read the frames.');
    }
    reader.clearRect(0, 0, width, height);
    reader.drawImage(canvas, 0, 0);
    return reader.getImageData(0, 0, width, height).data.buffer as ArrayBuffer;
  };
}

/** The mix as 32-bit float little-endian, interleaved, in pieces of at most `AUDIO_WRITE_BYTES`. */
function* interleavedPieces(pcm: Pcm): Generator<ArrayBuffer> {
  const [left, right] = pcm.channels;
  if (pcm.sampleRate !== EXPORT_SAMPLE_RATE || !left || !right || pcm.channels.length !== 2) {
    throw new Error('The mix must be 48 kHz stereo.');
  }
  const framesPerPiece = AUDIO_WRITE_BYTES / 8;
  for (let start = 0; start < left.length; start += framesPerPiece) {
    const count = Math.min(framesPerPiece, left.length - start);
    const piece = new DataView(new ArrayBuffer(count * 8));
    for (let k = 0; k < count; k++) {
      piece.setFloat32(k * 8, left[start + k] ?? 0, true);
      piece.setFloat32(k * 8 + 4, right[start + k] ?? 0, true);
    }
    yield piece.buffer;
  }
}

/** The encoder for a job whose encoder is `ffmpeg`. */
export function createRawFrameEncoder(
  job: ExportJob,
  sink: ExportSink,
  readPixels: ReadPixels = canvasPixelReader(),
  profiler: ExportProfiler = createProfiler(false),
): ExportEncoder {
  const { width, height, fps } = job.video;
  const format: RawFrameFormat = { width, height, fps, pixelFormat: 'rgba' };
  let started = false;
  let nextFrame = 0;
  let cancelled = false;
  /** The frame on its way to the main process. */
  let sending: Promise<void> = Promise.resolve();

  /** Hands frame `index` to the main process; the time it takes to answer is its `rtt`. */
  function send(pixels: ArrayBuffer, index: number): Promise<void> {
    if (!profiler.enabled) return sink.writeFrames(pixels);
    profiler.sendStarted(pixels.byteLength);
    const started = performance.now();
    // The synchronous part of the call (copying the bytes across) is its `invoke`.
    const sending = profiler.time('invoke', () => sink.writeFrames(pixels));
    return sending.finally(() => {
      profiler.sendEnded();
      profiler.record(index, 'rtt', performance.now() - started);
    });
  }

  function check(): void {
    if (cancelled) throw new IpcCallError('CANCELLED', 'The export was cancelled.');
  }

  return {
    async writeAudio(pcm) {
      check();
      if (started) throw new Error('The audio was written already.');
      let position = 0;
      for (const piece of interleavedPieces(pcm)) {
        await sink.writeAudio(position, piece);
        check();
        position += piece.byteLength;
      }
      await sink.startFfmpeg(format);
      started = true;
    },

    async addFrame(canvas, index) {
      check();
      if (!started) throw new Error('The audio must be written before the frames.');
      if (index !== nextFrame) {
        throw new Error(`Frame ${index} was given where frame ${nextFrame} was due.`);
      }
      if (canvas.width !== width || canvas.height !== height) {
        throw new Error(`The canvas is ${canvas.width}×${canvas.height}, not the video's size.`);
      }
      nextFrame++;
      const pixels = profiler.time('read', () => readPixels(canvas, width, height));
      await profiler.timeAsync('wait', () => sending);
      check();
      sending = send(pixels, index);
      // A failed send is reported by the next call (or `finish`), not as an unhandled rejection.
      sending.catch(() => {});
    },

    async finish() {
      check();
      await sending;
      check();
    },

    cancel() {
      cancelled = true;
    },
  };
}
