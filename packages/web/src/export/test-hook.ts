/**
 * A read-only view of the exports the render window loaded, for the end-to-end tests: exposed
 * as `window.__ordTestExports`, by job id. It only exists in builds made with `ORD_TEST_HOOKS=1`
 * (see `vite.config.ts`); in other builds the code below is removed as dead code.
 */

import { BytesHasher, hashBytes } from '../render/media/hash-bytes.ts';
import type { MixPlan, Pcm } from './audio/mix-types.ts';
import type { LoadedExport } from './export-load.ts';

/** The storage key of the list of frame indexes whose pictures a test wants kept. */
const KEEP_FRAMES_KEY = 'ordTestKeepFrames';

/** The storage key a test sets to 1 to have the sound of an export kept as samples, not only hashed. */
const KEEP_AUDIO_KEY = 'ordTestKeepAudio';

/** The most bytes of samples kept for one export (a sound over it is only hashed). */
const KEEP_AUDIO_BYTES = 256 * 1024 * 1024;

/** The storage key a test sets to 1 to have the mix plan of an export kept (a plan is large). */
const KEEP_MIX_PLAN_KEY = 'ordTestKeepMixPlan';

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
    results: loaded.scenes?.data.play ?? null,
    finalPp: loaded.widgets.performance?.finalPp ?? null,
    frameHashes: [],
    pictures: {},
    audio: {},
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
 * Keeps the mix plan of job `id` when the test asked for it (`ordTestKeepMixPlan` in the storage
 * the two windows share); a copy: the plan is plain data, so a test can store it as JSON. Does
 * nothing outside test builds.
 */
export function recordMixPlan(id: string, plan: MixPlan): void {
  if (!__ORD_TEST_HOOKS__ || localStorage.getItem(KEEP_MIX_PLAN_KEY) !== '1') return;
  const snapshot = window.__ordTestExports?.exports[id];
  if (snapshot) snapshot.mixPlan = structuredClone(plan);
}

/**
 * Keeps a fingerprint of a sound of job `id` under the name `stage`, which arrives in blocks
 * (`add`) and is finished by `finish`: the hash of every channel's samples, and the samples
 * themselves when the test asked for them (`ordTestKeepAudio` in the storage the two windows
 * share; a sound that would take the kept samples past their limit is only hashed). The stages
 * are `mix`, the finished mix before it is encoded, and `media:<hash>` for the sound each media
 * file hands to the mixer: the tests compare the sound, which a lossy encoder would not show
 * exactly. Does nothing outside test builds.
 */
export class AudioRecorder {
  readonly #id: string;
  readonly #stage: string;
  readonly #sampleRate: number;
  readonly #hashers: BytesHasher[];
  /** The blocks of each channel, copied, while the sound still fits what may be kept; null once it does not. */
  #kept: Float32Array[][] | null = null;
  #frames = 0;

  constructor(id: string, stage: string, sampleRate: number, channels: number) {
    this.#id = id;
    this.#stage = stage;
    this.#sampleRate = sampleRate;
    this.#hashers = Array.from({ length: channels }, () => new BytesHasher());
    if (__ORD_TEST_HOOKS__ && localStorage.getItem(KEEP_AUDIO_KEY) === '1') {
      this.#kept = this.#hashers.map(() => []);
    }
  }

  /** The kept samples of the other stages of the export, in bytes. */
  #keptElsewhere(): number {
    const kept = window.__ordTestExports?.exports[this.#id]?.audioPcm ?? {};
    return Object.entries(kept).reduce(
      (sum, [stage, entry]) =>
        stage === this.#stage
          ? sum
          : sum + entry.channels.length * (entry.channels[0]?.length ?? 0) * 4,
      0,
    );
  }

  /** The next block of the sound (the channels it was made with). */
  add(block: Pcm): void {
    if (!__ORD_TEST_HOOKS__) return;
    for (const [c, channel] of block.channels.entries()) {
      this.#hashers[c]?.update(
        new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength),
      );
    }
    this.#frames += block.channels[0]?.length ?? 0;
    if (this.#kept === null) return;
    if (this.#hashers.length * this.#frames * 4 + this.#keptElsewhere() > KEEP_AUDIO_BYTES) {
      this.#kept = null;
      return;
    }
    for (const [c, channel] of block.channels.entries()) this.#kept[c]?.push(channel.slice());
  }

  finish(): void {
    if (!__ORD_TEST_HOOKS__) return;
    const snapshot = window.__ordTestExports?.exports[this.#id];
    if (!snapshot) return;
    snapshot.audio[this.#stage] = {
      hash: this.#hashers.map((hasher) => hasher.digest()).join(''),
      sampleRate: this.#sampleRate,
      channels: this.#hashers.length,
      frames: this.#frames,
    };
    if (this.#kept === null) return;
    snapshot.audioPcm ??= {};
    snapshot.audioPcm[this.#stage] = {
      sampleRate: this.#sampleRate,
      channels: this.#kept.map((blocks) => {
        const joined = new Float32Array(this.#frames);
        let at = 0;
        for (const part of blocks) {
          joined.set(part, at);
          at += part.length;
        }
        return joined;
      }),
    };
  }
}

/** Keeps the fingerprint of a sound that is whole (see `AudioRecorder`). */
export function recordAudioHash(id: string, stage: string, pcm: Pcm): void {
  if (!__ORD_TEST_HOOKS__) return;
  const recorder = new AudioRecorder(id, stage, pcm.sampleRate, pcm.channels.length);
  recorder.add(pcm);
  recorder.finish();
}
