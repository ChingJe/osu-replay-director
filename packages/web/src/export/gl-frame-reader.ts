/**
 * Reads the frame drawn on a WebGL 2 canvas back for ffmpeg, top row first. WebGL reads the
 * bottom row first, so the picture is turned over on the GPU while it is copied to a buffer of
 * the frame's size (`blitFramebuffer` with a flipped destination), and `readPixels` then writes
 * straight into the array to send: no row-by-row copy in JavaScript.
 *
 * The reader uses the context behind the renderer's back; `done` is called after each read so
 * that the renderer can forget what it knew of the context's state.
 */

export interface FrameReader {
  /** Reads the canvas as `rgba` into `into` (`width × height × 4` bytes), top row first. */
  read(into: Uint8Array): void;
  dispose(): void;
}

/** The framebuffer the canvas is copied to, flipped, and read from. */
export function createFlippedReader(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  done: () => void,
): FrameReader {
  const buffer = gl.createRenderbuffer();
  const framebuffer = gl.createFramebuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer);
  const complete = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  done();
  if (!complete) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteRenderbuffer(buffer);
    throw new Error('The frame read-back buffer is not complete.');
  }
  return {
    read(into) {
      // A blit is cut by the scissor box, and reads the canvas when nothing else is bound.
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
      gl.blitFramebuffer(0, 0, width, height, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, into);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      done();
    },
    dispose() {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteRenderbuffer(buffer);
    },
  };
}
