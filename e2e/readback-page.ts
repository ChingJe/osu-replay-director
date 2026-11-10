// The page script of the frame read-back end-to-end test (bundled by the test, run in the app's
// page): draws a test card on a WebGL canvas, reads it back the way the renderer does, and
// compares with the earlier row-by-row way.

import { createFlippedReader } from '../packages/web/src/export/gl-frame-reader.ts';
import { testCard } from '../test-support/frame-card.ts';

export interface ReadbackOptions {
  width: number;
  height: number;
}

export interface ReadbackResult {
  /** Bytes that differ between the earlier read-back and the new one. */
  differing: number;
  /** Bytes of the new read-back that differ from the card drawn (top row first). */
  differingFromCard: number;
}

/** A WebGL 2 canvas that keeps its drawing, with the card drawn on it (card row 0 at the top). */
function canvasWithCard(options: ReadbackOptions): {
  gl: WebGL2RenderingContext;
  card: Uint8Array;
} {
  const { width, height } = options;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error('WebGL 2 is not available.');
  const card = testCard(width, height).rgba;
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, card);
  const source = gl.createFramebuffer();
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
  gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  // Texture row 0 goes to the top row of the canvas.
  gl.blitFramebuffer(0, 0, width, height, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { gl, card };
}

/** The earlier read-back: WebGL's rows, turned over one by one in JavaScript. */
function readRowByRow(gl: WebGL2RenderingContext, width: number, height: number): Uint8Array {
  const read = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, read);
  const rowBytes = width * 4;
  const pixels = new Uint8Array(read.length);
  for (let y = 0; y < height; y++) {
    const from = (height - 1 - y) * rowBytes;
    pixels.set(read.subarray(from, from + rowBytes), y * rowBytes);
  }
  return pixels;
}

function countDifferences(a: Uint8Array, b: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
  return count;
}

async function readbackTest(options: ReadbackOptions): Promise<ReadbackResult> {
  const { width, height } = options;
  const { gl, card } = canvasWithCard(options);
  const before = readRowByRow(gl, width, height);
  const reader = createFlippedReader(gl, width, height, () => {});
  const after = new Uint8Array(width * height * 4);
  reader.read(after);
  // A second read gives the same again (the reader leaves nothing behind).
  const again = new Uint8Array(width * height * 4);
  reader.read(again);
  reader.dispose();
  return {
    differing: countDifferences(before, after) + countDifferences(after, again),
    differingFromCard: countDifferences(after, card),
  };
}

/** The entry points the test calls through `page.evaluate`. */
export interface ReadbackHooks {
  ordReadbackTest(options: ReadbackOptions): Promise<ReadbackResult>;
}

const hooks: ReadbackHooks = { ordReadbackTest: readbackTest };
Object.assign(window, hooks);
