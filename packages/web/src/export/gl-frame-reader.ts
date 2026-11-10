/**
 * Reads the frame drawn on a WebGL 2 canvas back for ffmpeg, top row first, on the GPU as far
 * as it goes. WebGL reads the bottom row first, so the picture is turned over while it is
 * copied to a texture of the frame's size (`blitFramebuffer` with a flipped destination, the
 * `FlipTarget`); `readPixels` then writes into a pixel buffer without waiting (`start`), and the
 * bytes are copied out when the GPU has passed a fence behind it (`finish`, see
 * `gl-readback-ring.ts`): no row-by-row copy in JavaScript, and the GPU draws the next frames
 * while the CPU works on this one. A reader for `rgba` reads that copy; the YUV reader
 * (`yuv-pack.ts`) packs it into 4:2:0 first.
 *
 * The readers use the context behind the renderer's back; `done` is called after each use so
 * that the renderer can forget what it knew of the context's state. What the renderer does not
 * keep track of (the scissor test and the colour mask) is put back as it was found.
 */

import type { YuvLayout } from '@ord/core';
import type { FrameSource } from './frame-source.ts';
import { READ_AHEAD, createReadbackRing } from './gl-readback-ring.ts';
import { createReaderGuard } from './gl-state.ts';

/** What a reader reads: `rgba`, or YUV 4:2:0 in a layout. */
export type FrameFormat = 'rgba' | YuvLayout;

/** A frame source that reads the renderer's canvas on the GPU, and can be released. */
export interface FrameReader extends FrameSource {
  readonly format: FrameFormat;
  /** Bytes of one frame in `format`. */
  readonly frameBytes: number;
  dispose(): void;
}

/** A texture the canvas is copied to, upside down so that row 0 is the picture's top row. */
export interface FlipTarget {
  readonly framebuffer: WebGLFramebuffer;
  readonly texture: WebGLTexture;
  /** Copies the canvas's drawing into the texture; call it inside `ReaderGuard.plain`. */
  capture(): void;
  dispose(): void;
}

/** The texture and framebuffer of a frame of `width × height`, or null when the GPU refuses them. */
export function createFlipTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): FlipTarget | null {
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const complete = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const dispose = (): void => {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
  };
  if (!complete || !texture || !framebuffer) {
    dispose();
    return null;
  }
  return {
    framebuffer,
    texture,
    capture() {
      // A blit is cut by the scissor box (the caller has it off, see `ReaderGuard.plain`); it reads
      // the canvas when nothing else is bound.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
      gl.blitFramebuffer(0, 0, width, height, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    },
    dispose,
  };
}

/** A reader of `rgba` frames. */
export function createRgbaReader(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  done: () => void,
): FrameReader {
  const target = createFlipTarget(gl, width, height);
  if (!target) {
    done();
    throw new Error('The frame read-back buffer is not complete.');
  }
  const frameBytes = width * height * 4;
  const ring = createReadbackRing(gl, frameBytes);
  done();
  const guard = createReaderGuard(gl);
  const begin = (force: boolean): void => {
    try {
      guard.run(
        () =>
          guard.plain(() => {
            target.capture();
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.framebuffer);
            ring.start(() => gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0));
          }),
        force,
      );
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      done();
    }
  };
  const finish = async (into: Uint8Array, signal?: AbortSignal): Promise<void> => {
    try {
      await ring.finish(into, signal);
    } catch (error) {
      // A lost context is the likelier reason for a read that does not finish: say so.
      guard.checkContext();
      throw error;
    }
    done();
  };
  return {
    format: 'rgba',
    frameBytes,
    readAhead: READ_AHEAD,
    start: () => begin(false),
    finish,
    async verify(signal) {
      begin(true);
      await finish(new Uint8Array(frameBytes), signal);
    },
    dispose() {
      guard.dispose();
      ring.dispose();
      target.dispose();
    },
  };
}
