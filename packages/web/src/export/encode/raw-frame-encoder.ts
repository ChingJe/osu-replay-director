/**
 * The ffmpeg encoder's side in the render window: the mix goes to the main process as 32-bit
 * float little-endian interleaved stereo (a temporary file ffmpeg reads), then ffmpeg is started
 * and each frame is read back from the canvas (top row first; YUV 4:2:0 made on the GPU in the
 * layout the encoder takes when that can be done, else `rgba`) and sent on.
 *
 * Frames move through three stages that overlap: the GPU makes a frame ready while later ones
 * are drawn (a read is started at `addFrame` and finished `readAhead` frames later), and up to
 * `framesInFlight` frames are on their way to the main process at once. The main process
 * writes them to ffmpeg in the order they were sent. Each frame has a buffer of its own until
 * its send is answered (the sink hands the bytes back then), so a frame cannot change while it
 * is on its way. When the sends are
 * all in flight, `addFrame` waits for one to be answered: ffmpeg's pace holds the drawing back.
 */

import type { ExportJob } from '@ord/core';
import { EXPORT_SAMPLE_RATE, encoderYuvLayout, rawFrameBytes } from '@ord/core';
import { IpcCallError } from '../../ipc.ts';
import type { Pcm } from '../audio/mix-types.ts';
import { createProfiler } from '../export-profile.ts';
import type { ExportProfiler } from '../export-profile.ts';
import type { FrameSource, FrameSourceFactory } from '../frame-source.ts';
import type { ExportEncoder, ExportSink } from './video-encoder.ts';

/** The audio goes to the main process in pieces of this size. */
const AUDIO_WRITE_BYTES = 4 * 1024 * 1024;

/** The frames that are on their way to the main process at once when the user did not choose. */
export const DEFAULT_FRAMES_IN_FLIGHT = 3;

/**
 * Packs the mix's blocks as 32-bit float little-endian, interleaved, into pieces of
 * `AUDIO_WRITE_BYTES` (the last one is shorter), so that few, large calls reach the main process
 * however the mix is cut into blocks.
 */
class AudioPacker {
  readonly #piece = new DataView(new ArrayBuffer(AUDIO_WRITE_BYTES));
  #used = 0;

  /** Adds `block`; `emit` takes each piece that fills up. */
  async add(block: Pcm, emit: (piece: ArrayBuffer) => Promise<void>): Promise<void> {
    const [left, right] = block.channels;
    if (block.sampleRate !== EXPORT_SAMPLE_RATE || !left || !right || block.channels.length !== 2) {
      throw new Error('The mix must be 48 kHz stereo.');
    }
    for (let k = 0; k < left.length; k++) {
      this.#piece.setFloat32(this.#used, left[k] ?? 0, true);
      this.#piece.setFloat32(this.#used + 4, right[k] ?? 0, true);
      this.#used += 8;
      if (this.#used === AUDIO_WRITE_BYTES) {
        // A copy: the piece's own buffer is filled again while the call is on its way.
        await emit(this.#piece.buffer.slice(0));
        this.#used = 0;
      }
    }
  }

  /** The piece under way, when it holds anything. */
  rest(): ArrayBuffer | null {
    return this.#used === 0 ? null : this.#piece.buffer.slice(0, this.#used);
  }
}

/** What the ffmpeg encoder can be tuned with; each is optional. */
export interface RawFrameEncoderOptions {
  /** Records the time of each step of every frame; none when absent. */
  profiler?: ExportProfiler;
  /**
   * The frames that may be on their way at once (each holds a buffer of one frame's bytes: 3 MB
   * at 1080p in YUV 4:2:0). The file does not depend on it: the frames are written in order
   * whatever the number.
   */
  framesInFlight?: number;
  /** ffmpeg's encoder thread count (0: its own choice). */
  threads?: number;
}

/** The encoder for a job whose encoder is `ffmpeg`. */
export function createRawFrameEncoder(
  job: ExportJob,
  sink: ExportSink,
  makeSource: FrameSourceFactory,
  options: RawFrameEncoderOptions = {},
): ExportEncoder {
  const {
    profiler = createProfiler(false),
    framesInFlight = DEFAULT_FRAMES_IN_FLIGHT,
    threads = 0,
  } = options;
  if (!Number.isInteger(framesInFlight) || framesInFlight < 1) {
    throw new Error('At least one frame must be allowed on its way to ffmpeg.');
  }
  const { width, height, fps } = job.video;
  if (job.video.encoder.kind !== 'ffmpeg') throw new Error('The job is not encoded by ffmpeg.');
  const layout = encoderYuvLayout(job.video.encoder.encoder);
  /** Made when ffmpeg is started: the frames come in its format (see `FrameSource`). */
  let source: FrameSource | null = null;
  let started = false;
  let nextFrame = 0;
  let cancelled = false;
  /** Aborted by `cancel`, to stop a read that waits for the GPU. */
  const abort = new AbortController();
  /** The numbers of the frames whose reads are started, oldest first. */
  const reading: number[] = [];
  /** The sends that are not answered yet. */
  const sends = new Set<Promise<void>>();
  /** The first send that failed; reported by the next call. */
  let failure: { error: unknown } | null = null;
  /** Buffers not in use; one more is made when none is free. */
  const free: Uint8Array[] = [];
  /** The audio's pieces on their way to the temporary file ffmpeg reads, and where the next one goes. */
  const packer = new AudioPacker();
  let audioPosition = 0;

  async function writePiece(piece: ArrayBuffer): Promise<void> {
    const position = audioPosition;
    audioPosition += piece.byteLength;
    await sink.writeAudio(position, piece);
  }

  function check(): void {
    if (cancelled) throw new IpcCallError('CANCELLED', 'The export was cancelled.');
    // A failed send is reported by the next call (or `finish`), not as an unhandled rejection.
    if (failure) throw failure.error;
  }

  /** Hands frame `index` to the main process; the time it takes to answer is its `rtt`. */
  function send(buffer: Uint8Array, index: number): void {
    const bytes = buffer.buffer as ArrayBuffer;
    // With the profiler off these calls do nothing but run the work.
    profiler.sendStarted(bytes.byteLength);
    const sentAt = performance.now();
    // The synchronous part of the call (handing the bytes over) is its `handover`.
    const sending = profiler
      .time('handover', () => sink.writeFrames(bytes), index)
      .finally(() => {
        profiler.sendEnded();
        profiler.record(index, 'rtt', performance.now() - sentAt);
      });
    const settled: Promise<void> = sending
      .then(
        // The sink gives the bytes back once it is done with them: the buffer is used again.
        (returned) => {
          free.push(new Uint8Array(returned));
        },
        (error: unknown) => {
          failure ??= { error };
        },
      )
      .finally(() => {
        sends.delete(settled);
      });
    sends.add(settled);
  }

  /** Finishes the oldest read and sends its frame, after waiting for a place among the sends. */
  async function sendOldest(frameSource: FrameSource): Promise<void> {
    const index = reading.shift();
    if (index === undefined) return;
    const buffer =
      free.pop() ??
      new Uint8Array(rawFrameBytes({ width, height, pixelFormat: frameSource.format }));
    try {
      await profiler.timeAsync('read', () => frameSource.finish(buffer, abort.signal), index);
    } catch (error) {
      // A read that stopped because the export was cancelled is that, not a failure of its own.
      check();
      throw error;
    }
    await profiler.timeAsync(
      'wait',
      async () => {
        while (sends.size >= framesInFlight) await Promise.race(sends);
      },
      index,
    );
    check();
    send(buffer, index);
  }

  return {
    async addAudio(block) {
      check();
      if (started) throw new Error('The audio was ended already.');
      await packer.add(block, writePiece);
      check();
    },

    async endAudio() {
      check();
      if (started) throw new Error('The audio was ended already.');
      const rest = packer.rest();
      if (rest !== null) await writePiece(rest);
      check();
      source = makeSource(layout);
      await sink.startFfmpeg({ width, height, fps, pixelFormat: source.format }, threads);
      // The one line that tells what this export's encoder was set up with (the render log).
      console.info(
        `ffmpeg encoder: frames as ${source.format}, ${framesInFlight} in flight, ` +
          `threads ${threads > 0 ? threads : 'automatic'}.`,
      );
      started = true;
    },

    async addFrame(canvas, index) {
      check();
      if (!started || !source) throw new Error('The audio must be ended before the frames.');
      if (index !== nextFrame) {
        throw new Error(`Frame ${index} was given where frame ${nextFrame} was due.`);
      }
      if (canvas.width !== width || canvas.height !== height) {
        throw new Error(`The canvas is ${canvas.width}×${canvas.height}, not the video's size.`);
      }
      nextFrame++;
      const frameSource = source;
      profiler.time('start', () => frameSource.start(), index);
      reading.push(index);
      while (reading.length > frameSource.readAhead) await sendOldest(frameSource);
    },

    async finish() {
      check();
      const frameSource = source;
      while (frameSource && reading.length > 0) await sendOldest(frameSource);
      while (sends.size > 0) await Promise.all(sends);
      check();
      // The checks of the GPU's errors are made now and then: one more, so that the export does
      // not end well with a tail of frames the GPU could not read.
      try {
        await frameSource?.verify?.(abort.signal);
      } catch (error) {
        // A look that stopped because the export was cancelled is that, not a failure of its own.
        check();
        throw error;
      }
      check();
    },

    cancel() {
      cancelled = true;
      abort.abort();
    },
  };
}
