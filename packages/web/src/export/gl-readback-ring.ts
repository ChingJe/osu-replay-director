/**
 * An asynchronous read-back of the GPU's frames: `readPixels` into a pixel buffer object
 * (the call returns at once), a fence behind it, and the bytes copied out once the fence has
 * been passed, so that the GPU draws the next frames while the CPU works on this one. A ring of
 * buffers holds the reads that are on their way, oldest first.
 *
 * The GPU's errors do not surface by themselves in WebGL (a failed read leaves zeros in the
 * buffer), so the ring looks for them now and then and fails the export rather than write a
 * video of zeros.
 */

import { ExportFailure } from './export-failure.ts';

/** Reads the GPU may be working on while the CPU deals with the oldest. */
export const READ_AHEAD = 2;

/** How long the GPU may take to pass a fence before the export fails, ms. */
export const FENCE_DEADLINE_MS = 20_000;

/**
 * The GPU's error flags are read after the first read and then after every this many reads
 * (reading them waits for the GPU, so not after every frame).
 */
export const ERROR_CHECK_EVERY = 30;

export interface ReadbackRingOptions {
  /** How long to wait for a fence (default {@link FENCE_DEADLINE_MS}). */
  deadlineMs?: number;
  /** Reads between looks at the error flags (default {@link ERROR_CHECK_EVERY}). */
  checkEvery?: number;
}

export interface ReadbackRing {
  /**
   * Starts a read: `issue` is called with a pixel buffer bound and makes the `readPixels` call
   * with offset 0. Fails when `READ_AHEAD + 1` reads are on their way.
   */
  start(issue: () => void): void;
  /**
   * Copies the oldest read's bytes to `into` once the GPU has finished it. Rejects with an
   * {@link ExportFailure} when the GPU takes too long or reports an error, and when `signal` is
   * aborted.
   */
  finish(into: Uint8Array, signal?: AbortSignal): Promise<void>;
  dispose(): void;
}

/** The most error flags {@link drainGlErrors} reads (a lost context may report one for ever). */
const MAX_ERROR_FLAGS = 32;

/** Reads every pending error flag of `gl`; the first error found, or `NO_ERROR`. */
export function drainGlErrors(gl: WebGL2RenderingContext): number {
  let first: number = gl.NO_ERROR;
  for (let flags = 0; flags < MAX_ERROR_FLAGS; flags++) {
    const error = gl.getError();
    if (error === gl.NO_ERROR) break;
    if (first === gl.NO_ERROR) first = error;
  }
  return first;
}

/** Lets the event loop turn (a message, not a timer, which a page may delay by milliseconds). */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/** Waits until `sync` has been passed by the GPU. */
async function passed(
  gl: WebGL2RenderingContext,
  sync: WebGLSync,
  deadlineMs: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  const deadline = performance.now() + deadlineMs;
  for (;;) {
    if (signal?.aborted) throw new Error('The read-back was cancelled.');
    const status = gl.clientWaitSync(sync, 0, 0);
    if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) return;
    if (status === gl.WAIT_FAILED) {
      throw new ExportFailure('The graphics card could not finish reading a frame.');
    }
    if (performance.now() > deadline) {
      throw new ExportFailure(
        'The graphics card did not finish reading a frame in time; the video was not written.',
      );
    }
    await nextTurn();
  }
}

export function createReadbackRing(
  gl: WebGL2RenderingContext,
  bytes: number,
  { deadlineMs = FENCE_DEADLINE_MS, checkEvery = ERROR_CHECK_EVERY }: ReadbackRingOptions = {},
): ReadbackRing {
  const depth = READ_AHEAD + 1;
  const buffers: WebGLBuffer[] = [];
  for (let i = 0; i < depth; i++) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    buffers.push(buffer);
  }
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const reads: Array<{ buffer: WebGLBuffer; sync: WebGLSync }> = [];
  let next = 0;
  let finished = 0;
  return {
    start(issue) {
      if (reads.length >= depth) throw new Error('The read-back ring is full.');
      const buffer = buffers[next]!;
      next = (next + 1) % depth;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      issue();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) throw new Error('The GPU gave no fence.');
      // The fence only moves once the commands have been sent.
      gl.flush();
      reads.push({ buffer, sync });
    },
    async finish(into, signal) {
      const read = reads[0];
      if (!read) throw new Error('No read is on its way.');
      await passed(gl, read.sync, deadlineMs, signal);
      reads.shift();
      gl.deleteSync(read.sync);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, read.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, into);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      if (finished++ % checkEvery === 0) {
        const error = drainGlErrors(gl);
        if (error !== gl.NO_ERROR) {
          throw new ExportFailure(
            `The graphics card reported an error (code ${error}) while the frames were read back; the video was not written.`,
          );
        }
      }
    },
    dispose() {
      for (const read of reads) gl.deleteSync(read.sync);
      reads.length = 0;
      for (const buffer of buffers) gl.deleteBuffer(buffer);
    },
  };
}
