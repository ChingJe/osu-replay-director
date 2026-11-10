// The page script of the frame read-back end-to-end test (bundled by the test, run in the app's
// page): draws a test card on a WebGL canvas, reads it back the way the renderer does, and
// compares with the earlier row-by-row way.

import { canPackYuv } from '@ord/core';
import type { YuvLayout } from '@ord/core';
import { createRgbaReader } from '../packages/web/src/export/gl-frame-reader.ts';
import { createYuvReader } from '../packages/web/src/export/yuv-pack.ts';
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

function plainContext(width: number, height: number): WebGL2RenderingContext {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error('WebGL 2 is not available.');
  return gl;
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
  const reader = createRgbaReader(gl, width, height, () => {});
  const after = new Uint8Array(width * height * 4);
  reader.start();
  await reader.finish(after);
  // A second read gives the same again (the reader leaves nothing behind).
  const again = new Uint8Array(width * height * 4);
  reader.start();
  await reader.finish(again);
  reader.dispose();
  return {
    differing: countDifferences(before, after) + countDifferences(after, again),
    differingFromCard: countDifferences(after, card),
  };
}

export interface YuvOptions extends ReadbackOptions {
  layout: YuvLayout;
}

export interface YuvResult {
  /** Whether the GPU packed the frame (else the reader is null and the fallback is `rgba`). */
  packed: boolean;
  /** The packed frame, base64 (twice read, after checking both reads are the same). */
  bytes: string;
  /** Bytes in which two reads of the same canvas differ. */
  differing: number;
}

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

/** Reads the card packed as YUV 4:2:0 on the GPU. */
async function yuvTest(options: YuvOptions): Promise<YuvResult> {
  const { width, height, layout } = options;
  // A size the packing refuses has no card; the reader is asked all the same.
  const gl = canPackYuv(width, height) ? canvasWithCard(options).gl : plainContext(width, height);
  const reader = createYuvReader(gl, width, height, layout, () => {});
  if (!reader) return { packed: false, bytes: '', differing: 0 };
  const first = new Uint8Array(reader.frameBytes);
  const second = new Uint8Array(reader.frameBytes);
  reader.start();
  await reader.finish(first);
  reader.start();
  await reader.finish(second);
  reader.dispose();
  return {
    packed: reader.format === layout,
    bytes: base64(first),
    differing: countDifferences(first, second),
  };
}

export interface RingOptions extends ReadbackOptions {
  layout: 'rgba' | YuvLayout;
  frames: number;
}

export interface RingResult {
  /** The frames whose bytes were not the colour they were drawn in. */
  wrong: number[];
  readAhead: number;
  /** The most reads that were started and not finished at once. */
  maxPending: number;
}

/** The colour frame `k` is drawn in. */
const colourOf = (k: number): [number, number, number] => [
  (k * 37 + 20) % 256,
  (k * 91 + 50) % 256,
  (k * 53 + 90) % 256,
];

/**
 * Draws frames of different flat colours and reads them back the way the encoder does (the
 * oldest finished after `readAhead` newer ones are started): every frame must come back in the
 * colour it was drawn in, not in that of a later frame that reused its buffer.
 */
async function ringTest(options: RingOptions): Promise<RingResult> {
  const { width, height, layout, frames } = options;
  const gl = plainContext(width, height);
  const forget = (): void => {};
  const reader =
    layout === 'rgba'
      ? createRgbaReader(gl, width, height, forget)
      : createYuvReader(gl, width, height, layout, forget);
  if (!reader) throw new Error('The reader was refused.');
  const into = new Uint8Array(reader.frameBytes);
  const wrong: number[] = [];
  const pending: number[] = [];
  let maxPending = 0;
  const check = (k: number): void => {
    const [r, g, b] = colourOf(k);
    if (layout === 'rgba') {
      const last = into.length - 4;
      const ok = [0, last].every(
        (at) => into[at] === r && into[at + 1] === g && into[at + 2] === b && into[at + 3] === 255,
      );
      if (!ok) wrong.push(k);
      return;
    }
    const luma = 16 + 219 * (0.2126 * (r / 255) + 0.7152 * (g / 255) + 0.0722 * (b / 255));
    const ok = [0, width * height - 1].every((at) => Math.abs((into[at] ?? 0) - luma) <= 1);
    if (!ok) wrong.push(k);
  };
  const finishOldest = async (): Promise<void> => {
    const k = pending.shift() as number;
    await reader.finish(into);
    check(k);
  };
  for (let k = 0; k < frames; k++) {
    const [r, g, b] = colourOf(k);
    gl.clearColor(r / 255, g / 255, b / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    reader.start();
    pending.push(k);
    maxPending = Math.max(maxPending, pending.length);
    while (pending.length > reader.readAhead) await finishOldest();
  }
  while (pending.length > 0) await finishOldest();
  const { readAhead } = reader;
  reader.dispose();
  return { wrong, readAhead, maxPending };
}

/** The entry points the test calls through `page.evaluate`. */
export interface ReadbackHooks {
  ordReadbackTest(options: ReadbackOptions): Promise<ReadbackResult>;
  ordYuvTest(options: YuvOptions): Promise<YuvResult>;
  ordRingTest(options: RingOptions): Promise<RingResult>;
}

const hooks: ReadbackHooks = {
  ordReadbackTest: readbackTest,
  ordYuvTest: yuvTest,
  ordRingTest: ringTest,
};
Object.assign(window, hooks);
