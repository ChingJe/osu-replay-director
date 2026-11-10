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

/** The BT.709 limited-range Y, U and V of a flat colour. */
function yuvOf(r: number, g: number, b: number): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const luma = 0.2126 * rn + 0.7152 * gn + 0.0722 * bn;
  return [16 + 219 * luma, 128 + (224 * (bn - luma)) / 1.8556, 128 + (224 * (rn - luma)) / 1.5748];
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
    const [luma, u, v] = yuvOf(r, g, b);
    const planeSize = width * height;
    // The first and last byte of the luma, and of each chroma plane: the whole frame, not only
    // the part that is read first, came from this frame's buffer.
    const chroma =
      layout === 'yuv420p'
        ? [
            [planeSize, u],
            [planeSize + planeSize / 4 - 1, u],
            [planeSize + planeSize / 4, v],
            [into.length - 1, v],
          ]
        : [
            [planeSize, u],
            [planeSize + 1, v],
            [into.length - 2, u],
            [into.length - 1, v],
          ];
    const checks: Array<[number, number]> = [
      [0, luma],
      [planeSize - 1, luma],
      ...(chroma as Array<[number, number]>),
    ];
    if (!checks.every(([at, expected]) => Math.abs((into[at] ?? 0) - expected) <= 1)) {
      wrong.push(k);
    }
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
  // The look at the end of an export, with nothing on its way.
  await reader.verify?.();
  const { readAhead } = reader;
  reader.dispose();
  return { wrong, readAhead, maxPending };
}

export type Fault = 'compile' | 'link' | 'flipBuffer' | 'packBuffer' | 'glError' | 'staleError';

export interface FaultResult {
  /** Whether the packing reader was made. */
  packed: boolean;
  /** How many times the reader gave the renderer back its state. */
  forgot: number;
  /** GL objects made and not deleted, by kind (empty when nothing leaked). */
  leaked: string[];
  /** Whether frames could still be read afterwards on the same context (`rgba`, and packed unless faulted). */
  readsAfterwards: boolean;
}

/** `gl` with a failure put into the calls of one kind, and a count of what is made and deleted. */
function withFault(gl: WebGL2RenderingContext, fault: Fault) {
  const made: Record<string, number> = {};
  let bufferStatusCalls = 0;
  let errorOnNextRead = false;
  const proxy = new Proxy(gl, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;
      if (typeof value !== 'function') return value;
      const name = String(property);
      return (...args: unknown[]) => {
        const create =
          /^create(Buffer|Texture|Framebuffer|Renderbuffer|Program|Shader|VertexArray)$/.exec(name);
        const remove =
          /^delete(Buffer|Texture|Framebuffer|Renderbuffer|Program|Shader|VertexArray)$/.exec(name);
        if (create) made[create[1]!] = (made[create[1]!] ?? 0) + 1;
        if (remove && args[0]) made[remove[1]!] = (made[remove[1]!] ?? 0) - 1;
        if (fault === 'compile' && name === 'getShaderParameter' && args[1] === gl.COMPILE_STATUS) {
          return false;
        }
        if (fault === 'link' && name === 'getProgramParameter' && args[1] === gl.LINK_STATUS) {
          return false;
        }
        if (name === 'checkFramebufferStatus') {
          bufferStatusCalls++;
          const failing = fault === 'flipBuffer' ? 1 : fault === 'packBuffer' ? 2 : 0;
          if (bufferStatusCalls === failing) return gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT;
        }
        if (fault === 'glError' && name === 'drawArrays') errorOnNextRead = true;
        if (name === 'getError' && errorOnNextRead) {
          errorOnNextRead = false;
          return gl.INVALID_OPERATION;
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { proxy, made };
}

/** Makes a packing reader on a context with a failure in it, and checks what is left of that. */
async function faultTest(options: ReadbackOptions & { layout: YuvLayout; fault: Fault }) {
  const { width, height, layout, fault } = options;
  const gl = plainContext(width, height);
  gl.clearColor(0.2, 0.4, 0.6, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (fault === 'staleError') {
    // Errors of other work that is not ours: two kinds of flag are set.
    gl.activeTexture(0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const { proxy, made } = withFault(gl, fault);
  let forgot = 0;
  const reader = createYuvReader(proxy, width, height, layout, () => {
    forgot++;
  });
  const packed = reader !== null;
  const leaked = Object.entries(made)
    .filter(([, count]) => count !== 0)
    .map(([kind]) => kind);
  reader?.dispose();
  // The same context goes on: an rgba reader, and (unless the fault is in the shader) a packing one.
  gl.getError();
  const rgba = createRgbaReader(gl, width, height, () => {});
  const into = new Uint8Array(rgba.frameBytes);
  rgba.start();
  await rgba.finish(into);
  rgba.dispose();
  let readsAfterwards = into[0] === 51 && into[2] === 153;
  const again = createYuvReader(gl, width, height, layout, () => {});
  if (!again) readsAfterwards = false;
  else {
    const frame = new Uint8Array(again.frameBytes);
    again.start();
    await again.finish(frame);
    again.dispose();
    readsAfterwards &&= Math.abs((frame[0] ?? 0) - yuvOf(51, 102, 153)[0]) <= 1;
  }
  return { packed, forgot, leaked: packed ? [] : leaked, readsAfterwards };
}

export interface StateResult {
  scissor: boolean;
  scissorBox: number[];
  colourMask: boolean[];
  /** The first luma byte (or red) read was the frame's colour though the scissor was on. */
  colourRight: boolean;
}

/** Reads with the scissor test on and a colour mask set, and says what the context was left with. */
async function stateTest(
  options: ReadbackOptions & { layout: 'rgba' | YuvLayout },
): Promise<StateResult> {
  const { width, height, layout } = options;
  const gl = plainContext(width, height);
  gl.clearColor(0.9, 0.1, 0.5, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  // The colour mask the context has when the reader is made is the one it is given back (it is
  // asked for once): alpha is masked, which a pass that did not set a full mask would show.
  gl.colorMask(true, true, true, false);
  const reader =
    layout === 'rgba'
      ? createRgbaReader(gl, width, height, () => {})
      : createYuvReader(gl, width, height, layout, () => {});
  if (!reader) throw new Error('The reader was refused.');
  // Another colour than the reader was made with, so that a pass the scissor cut shows.
  gl.clearColor(0.2, 0.4, 0.6, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(1, 2, 5, 6);
  const into = new Uint8Array(reader.frameBytes);
  reader.start();
  await reader.finish(into);
  reader.dispose();
  const [luma] = yuvOf(51, 102, 153);
  const last = into.length - 4;
  const colourRight =
    layout === 'rgba'
      ? [0, last].every((at) => into[at] === 51 && into[at + 1] === 102 && into[at + 2] === 153)
      : [0, width * height - 1].every((at) => Math.abs((into[at] ?? 0) - luma) <= 1);
  return {
    scissor: gl.isEnabled(gl.SCISSOR_TEST),
    scissorBox: [...(gl.getParameter(gl.SCISSOR_BOX) as Int32Array)],
    colourMask: gl.getParameter(gl.COLOR_WRITEMASK) as boolean[],
    colourRight,
  };
}

export interface ScopeResult {
  /** The message `start` failed with, or null. */
  failed: string | null;
}

/**
 * Starts a read after work of other code left a GL error pending (`before`), or with an error
 * raised by the reader's own call (`during`, a call of the proxy that is invalid).
 */
async function scopeTest(
  options: ReadbackOptions & { layout: 'rgba' | YuvLayout; when: 'before' | 'during' },
): Promise<ScopeResult> {
  const { width, height, layout, when } = options;
  const gl = plainContext(width, height);
  gl.clearColor(0.2, 0.4, 0.6, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  let breakRead = false;
  const proxy = new Proxy(gl, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        // An invalid call among the reader's own: a read into a buffer that is not there.
        if (breakRead && property === 'readPixels') {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.activeTexture(0);
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  const reader =
    layout === 'rgba'
      ? createRgbaReader(proxy, width, height, () => {})
      : createYuvReader(proxy, width, height, layout, () => {});
  if (!reader) throw new Error('The reader was refused.');
  if (when === 'before') gl.activeTexture(0);
  else breakRead = true;
  try {
    reader.start();
    await reader.finish(new Uint8Array(reader.frameBytes));
    return { failed: null };
  } catch (error) {
    return { failed: (error as Error).message };
  } finally {
    reader.dispose();
  }
}

export interface LostResult {
  /** The messages `start` and `verify` failed with after the context was lost (null: did not fail). */
  start: string | null;
  verify: string | null;
}

/** Loses the context under a reader and asks it to read. */
async function lostTest(
  options: ReadbackOptions & { layout: 'rgba' | YuvLayout },
): Promise<LostResult> {
  const { width, height, layout } = options;
  const gl = plainContext(width, height);
  gl.clearColor(0.2, 0.4, 0.6, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const reader =
    layout === 'rgba'
      ? createRgbaReader(gl, width, height, () => {})
      : createYuvReader(gl, width, height, layout, () => {});
  if (!reader) throw new Error('The reader was refused.');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const message = (run: () => unknown): Promise<string | null> =>
    Promise.resolve()
      .then(run)
      .then(
        () => null,
        (error: unknown) => (error as Error).message,
      );
  const start = await message(() => reader.start());
  const verify = await message(() => reader.verify?.());
  return { start, verify };
}

/** The entry points the test calls through `page.evaluate`. */
export interface ReadbackHooks {
  ordFaultTest(
    options: ReadbackOptions & { layout: YuvLayout; fault: Fault },
  ): Promise<FaultResult>;
  ordStateTest(options: ReadbackOptions & { layout: 'rgba' | YuvLayout }): Promise<StateResult>;
  ordLostTest(options: ReadbackOptions & { layout: 'rgba' | YuvLayout }): Promise<LostResult>;
  ordScopeTest(
    options: ReadbackOptions & { layout: 'rgba' | YuvLayout; when: 'before' | 'during' },
  ): Promise<ScopeResult>;
  ordReadbackTest(options: ReadbackOptions): Promise<ReadbackResult>;
  ordYuvTest(options: YuvOptions): Promise<YuvResult>;
  ordRingTest(options: RingOptions): Promise<RingResult>;
}

const hooks: ReadbackHooks = {
  ordReadbackTest: readbackTest,
  ordYuvTest: yuvTest,
  ordRingTest: ringTest,
  ordFaultTest: faultTest,
  ordStateTest: stateTest,
  ordScopeTest: scopeTest,
  ordLostTest: lostTest,
};
Object.assign(window, hooks);
