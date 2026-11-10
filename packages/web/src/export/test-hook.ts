/**
 * A read-only view of the exports the render window loaded, for the end-to-end tests: exposed
 * as `window.__ordTestExports`, by job id. It only exists in builds made with `ORD_TEST_HOOKS=1`
 * (see `vite.config.ts`); in other builds the code below is removed as dead code.
 */

import type { LoadedExport } from './export-load.ts';

/** The storage key of the list of frame indexes whose pictures a test wants kept. */
const KEEP_FRAMES_KEY = 'ordTestKeepFrames';

/** The storage key a test sets to 1 to have ffmpeg's frames read back as `rgba`, not packed as YUV. */
const RGBA_FRAMES_KEY = 'ordTestRgbaFrames';

/** Whether a test asked for `rgba` frames (the route before YUV packing). False outside test builds. */
export function testWantsRgbaFrames(): boolean {
  if (!__ORD_TEST_HOOKS__) return false;
  return localStorage.getItem(RGBA_FRAMES_KEY) === '1';
}

/** Keeps what job `id` loaded. Does nothing outside test builds. */
export function exposeExportHook(id: string, loaded: LoadedExport): void {
  if (!__ORD_TEST_HOOKS__) return;
  const snapshot: NonNullable<Window['__ordTestExports']>['exports'][string] = structuredClone({
    durationMs: loaded.durationMs,
    extent: loaded.facts.play,
    firstFrame: loaded.firstFrame,
    frameCount: loaded.frameCount,
    offline: Object.fromEntries(loaded.offline.names),
    results: loaded.scenes?.play ?? null,
    finalPp: loaded.widgets.performance?.finalPp ?? null,
    frameHashes: [],
    pictures: {},
    audioHash: null,
  });
  window.__ordTestExports ??= { exports: {} };
  window.__ordTestExports.exports[id] = snapshot;
}

/** The read-back buffer of `hashCanvas`, kept between frames. */
let pixels: Uint8Array | null = null;

/**
 * A hash of the pixels of `canvas`'s WebGL drawing buffer (read back before an encoder takes it:
 * the tests compare the pictures drawn, which a lossy or hardware encoder would not show exactly);
 * null without a context.
 */
export function hashCanvas(canvas: HTMLCanvasElement): string | null {
  const gl = canvas.getContext('webgl2');
  if (!gl) return null;
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
  if (pixels?.length !== width * height * 4) pixels = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return hashBytes(pixels);
}

/**
 * What share of the pixels of `canvas`'s drawing buffer are not black, sampled (0 for a canvas
 * with nothing drawn on it); null without a context.
 */
export function litShare(canvas: HTMLCanvasElement): number | null {
  const gl = canvas.getContext('webgl2');
  if (!gl) return null;
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
  const row = new Uint8Array(width * 4);
  let lit = 0;
  let sampled = 0;
  for (let y = 0; y < height; y += 9) {
    gl.readPixels(0, y, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
    for (let x = 0; x < width; x += 7) {
      sampled++;
      if (row[x * 4]! + row[x * 4 + 1]! + row[x * 4 + 2]! > 0) lit++;
    }
  }
  return lit / Math.max(1, sampled);
}

/**
 * Keeps a hash of the pixels of frame `index` of job `id`, drawn on `canvas`. Does nothing
 * outside test builds.
 */
export function recordFrameHash(id: string, index: number, canvas: HTMLCanvasElement): void {
  if (!__ORD_TEST_HOOKS__) return;
  const snapshot = window.__ordTestExports?.exports[id];
  const hash = hashCanvas(canvas);
  if (!snapshot || hash === null) return;
  snapshot.frameHashes[index] = hash;
  // The pictures of the frames a test asked for (the page keeps the list in its storage, which
  // the render window shares), to look at.
  const keep = JSON.parse(localStorage.getItem(KEEP_FRAMES_KEY) ?? '[]') as number[];
  if (keep.includes(index)) {
    snapshot.pictures ??= {};
    snapshot.pictures[index] = canvas.toDataURL('image/png');
  }
}

/**
 * Keeps a hash of the mixed audio of job `id` (every channel's samples, before they are encoded):
 * the tests compare the sound mixed, which a lossy encoder would not show exactly. Does nothing
 * outside test builds.
 */
export function recordAudioHash(id: string, channels: readonly Float32Array[]): void {
  if (!__ORD_TEST_HOOKS__) return;
  const snapshot = window.__ordTestExports?.exports[id];
  if (!snapshot) return;
  snapshot.audioHash = channels
    .map((channel) =>
      hashBytes(new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength)),
    )
    .join('');
}

/** Two 32-bit FNV-1a hashes of the bytes' 32-bit words (in two orders), as 16 hex digits. */
export function hashBytes(bytes: Uint8Array): string {
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    a = Math.imul(a ^ word, 0x01000193);
    b = Math.imul(b ^ (word + i), 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
