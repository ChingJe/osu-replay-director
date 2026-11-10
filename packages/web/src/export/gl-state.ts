/**
 * What the frame readers do around their own GL calls, on a context the renderer shares: keep
 * the state their calls need (no scissor, a full colour mask) and put back what the renderer does
 * not keep track of, and tell errors of their own calls from those of other work.
 */

import { ExportFailure } from './export-failure.ts';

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

/**
 * Runs `work`, the reader's own GL calls, with the scissor test off and a full colour mask (the
 * renderer may have left either as it likes, and neither may cut or mask the frame), and puts
 * both back, also when `work` throws: the scissor test as it is found (the client keeps track of
 * it, so asking is free), the colour mask as `mask` says. The mask is not asked for here: that
 * is a round trip to the GPU process that waits for all the frame's drawing to be decoded, so a
 * reader asks once when it is made (`createReaderGuard`).
 */
export function withPlainState(
  gl: WebGL2RenderingContext,
  mask: readonly boolean[],
  work: () => void,
): void {
  const scissor = gl.isEnabled(gl.SCISSOR_TEST);
  if (scissor) gl.disable(gl.SCISSOR_TEST);
  gl.colorMask(true, true, true, true);
  try {
    work();
  } finally {
    gl.colorMask(mask[0] ?? true, mask[1] ?? true, mask[2] ?? true, mask[3] ?? true);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
  }
}

/**
 * The GPU's error flags are checked for the first read and then every this many reads: reading
 * them waits for the GPU's command stream (about a millisecond a frame on a real GPU), and a
 * failure that lasts shows again at the next check, within about a second.
 */
export const ERROR_CHECK_EVERY = 60;

const LOST_MESSAGE =
  'The graphics card was lost while the frames were read back; the video was not written.';

/**
 * Runs `work`, the reader's own GL calls, and fails the export when one of them raised a GL
 * error: a failed read would leave zeros in the frame, and WebGL says nothing of it otherwise.
 * Errors that were pending before (raised by the renderer's own drawing, say) are read away
 * first and are not ours, so they never fail a good export.
 */
export function failOnOwnErrors(gl: WebGL2RenderingContext, work: () => void): void {
  drainGlErrors(gl);
  work();
  const error = drainGlErrors(gl);
  if (error !== gl.NO_ERROR) {
    throw new ExportFailure(
      `The graphics card reported an error (code ${error}) while a frame was read back; the video was not written.`,
    );
  }
}

/** What a reader keeps to notice that the GPU failed: see {@link createReaderGuard}. */
export interface ReaderGuard {
  /**
   * Runs `work`, a read's own GL calls. It is run under {@link failOnOwnErrors} for the first
   * read, every {@link ERROR_CHECK_EVERY} reads, and when `force`; otherwise as it is.
   */
  run(work: () => void, force?: boolean): void;
  /**
   * Runs `work` under {@link withPlainState}, with the colour mask the context had when the
   * guard was made (the renderer keeps it full between frames).
   */
  plain(work: () => void): void;
  /** Fails when the context was lost (it costs nothing). */
  checkContext(): void;
  dispose(): void;
}

export function createReaderGuard(
  gl: WebGL2RenderingContext,
  every = ERROR_CHECK_EVERY,
): ReaderGuard {
  // Asked once: it is a round trip that waits for the GPU process to decode what is queued.
  const mask = gl.getParameter(gl.COLOR_WRITEMASK) as boolean[];
  let reads = 0;
  let lost = false;
  const onLost = (): void => {
    lost = true;
  };
  const canvas = gl.canvas as HTMLCanvasElement | OffscreenCanvas | undefined;
  canvas?.addEventListener('webglcontextlost', onLost);
  const checkContext = (): void => {
    if (lost || gl.isContextLost()) throw new ExportFailure(LOST_MESSAGE);
  };
  return {
    run(work, force = false) {
      checkContext();
      if (force || reads++ % every === 0) failOnOwnErrors(gl, work);
      else work();
    },
    plain: (work) => withPlainState(gl, mask, work),
    checkContext,
    dispose() {
      canvas?.removeEventListener('webglcontextlost', onLost);
    },
  };
}
