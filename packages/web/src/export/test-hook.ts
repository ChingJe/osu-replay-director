/**
 * A read-only view of the exports the render window loaded, for the end-to-end tests: exposed
 * as `window.__ordTestExports`, by job id. It only exists in builds made with `ORD_TEST_HOOKS=1`
 * (see `vite.config.ts`); in other builds the code below is removed as dead code.
 */

import { BytesHasher, hashBytes } from '../render/media/hash-bytes.ts';
import type { MixPlan, Pcm } from './audio/mix-types.ts';
import type { LoadedExport } from './export-load.ts';

type Snapshot = NonNullable<Window['__ordTestExports']>['exports'][string];
type HalfFrame = NonNullable<Snapshot['halves']>[number]['left'];

/** The storage key of the list of frame indexes whose pictures a test wants kept. */
const KEEP_FRAMES_KEY = 'ordTestKeepFrames';

/** The storage key of the frame indexes whose pixels a test wants hashed, or `all`. */
const HASH_FRAMES_KEY = 'ordTestHashFrames';

/** The storage key of the frame indexes whose left and right halves a test wants hashed, or `all`. */
const HASH_HALVES_KEY = 'ordTestHashHalves';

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

/**
 * The storage key a test sets to a number of milliseconds to make the hardware video encoder of
 * the built-in encoder stall (it takes frames and never outputs one) and to shorten the time
 * the encoder may be quiet to that, so that the software retry can be tested in a moment.
 */
const STALL_HARDWARE_KEY = 'ordTestStallHardwareEncoder';

/** The quiet time a test asked for (see {@link STALL_HARDWARE_KEY}); null when it did not. False outside test builds. */
export function testEncoderStallMs(): number | null {
  if (!__ORD_TEST_HOOKS__) return null;
  const asked = Number(localStorage.getItem(STALL_HARDWARE_KEY));
  return Number.isFinite(asked) && asked > 0 ? asked : null;
}

/**
 * `api` with a video encoder that stalls like a driver at fault when it is configured to use the
 * graphics card, when a test asked for it (see {@link STALL_HARDWARE_KEY}); `api` as it is
 * otherwise, and outside test builds.
 */
export function withStallingHardware<Api extends { VideoEncoder: typeof VideoEncoder }>(
  api: Api,
): Api {
  if (!__ORD_TEST_HOOKS__ || testEncoderStallMs() === null) return api;
  const Real = api.VideoEncoder;
  class Stalling extends EventTarget {
    readonly #real: VideoEncoder;
    #stalled = false;
    #closed = false;
    #queued = 0;
    constructor(init: VideoEncoderInit) {
      super();
      this.#real = new Real(init);
      this.#real.addEventListener('dequeue', () => this.dispatchEvent(new Event('dequeue')));
    }
    static isConfigSupported(config: VideoEncoderConfig): Promise<VideoEncoderSupport> {
      return Real.isConfigSupported(config);
    }
    get state(): CodecState {
      return this.#closed ? 'closed' : this.#stalled ? 'configured' : this.#real.state;
    }
    get encodeQueueSize(): number {
      return this.#stalled ? this.#queued : this.#real.encodeQueueSize;
    }
    configure(config: VideoEncoderConfig): void {
      this.#stalled = config.hardwareAcceleration !== 'prefer-software';
      if (!this.#stalled) this.#real.configure(config);
    }
    encode(frame: VideoFrame, options?: VideoEncoderEncodeOptions): void {
      if (this.#stalled) this.#queued++;
      else this.#real.encode(frame, options);
    }
    flush(): Promise<void> {
      return this.#stalled ? new Promise<void>(() => {}) : this.#real.flush();
    }
    close(): void {
      this.#closed = true;
      if (this.#real.state !== 'closed') this.#real.close();
    }
  }
  return { ...api, VideoEncoder: Stalling as unknown as typeof VideoEncoder };
}

/** Keeps what job `id` loaded. Does nothing outside test builds. */
export function exposeExportHook(id: string, loaded: LoadedExport): void {
  if (!__ORD_TEST_HOOKS__) return;
  const snapshot: Snapshot = structuredClone({
    durationMs: loaded.durationMs,
    extent: loaded.plays.first.facts.play,
    firstFrame: loaded.firstFrame,
    frameCount: loaded.frameCount,
    offline: Object.fromEntries(loaded.offline.names),
    results: loaded.scenes?.data.play ?? null,
    finalPp: loaded.plays.first.widgets.performance?.finalPp ?? null,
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
  const read = readCanvas(canvas);
  return read === null ? null : hashBytes(read.pixels);
}

function readCanvas(canvas: HTMLCanvasElement): { pixels: Uint8Array; width: number } | null {
  const gl = canvas.getContext('webgl2');
  if (!gl) return null;
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
  if (pixels?.length !== width * height * 4) pixels = new Uint8Array(width * height * 4);
  readCanvasPixels(gl, 0, 0, width, height, pixels);
  return { pixels, width };
}

/** The hash of columns `from` to `to` of a picture `width` wide, and whether they show more than one colour. */
function hashColumns(bytes: Uint8Array, width: number, from: number, to: number): HalfFrame {
  const hasher = new BytesHasher();
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2);
  let varied = false;
  for (let row = 0; row < words.length; row += width) {
    hasher.update(bytes.subarray((row + from) * 4, (row + to) * 4));
    for (let at = row + from; at < row + to && !varied; at++) varied = words[at] !== words[from];
  }
  return { hash: hasher.digest(), varied };
}

/**
 * Reads pixels of the canvas's own drawing buffer. `readPixels` reads whatever framebuffer is
 * bound for reading, which the renderer leaves pointing at an off-screen target after it has
 * drawn into one (a texture it makes for an element, say), so a read taken between two draws
 * could be the picture of that target and not the canvas's. The binding is put back as found.
 */
function readCanvasPixels(
  gl: WebGL2RenderingContext,
  x: number,
  y: number,
  width: number,
  height: number,
  into: Uint8Array,
): void {
  const bound = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  try {
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, into);
  } finally {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, bound);
  }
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
    readCanvasPixels(gl, 0, y, width, 1, row);
    for (let x = 0; x < width; x += 7) {
      sampled++;
      if (row[x * 4]! + row[x * 4 + 1]! + row[x * 4 + 2]! > 0) lit++;
    }
  }
  return lit / Math.max(1, sampled);
}

/** Whether the list a test keeps under `key` names the frame `index` (or all of them). */
function testAsksFor(key: string, index: number): boolean {
  const asked = localStorage.getItem(key);
  return asked === 'all' || (JSON.parse(asked ?? '[]') as number[]).includes(index);
}

/**
 * Keeps a hash of the pixels of frame `index` of job `id`, drawn on `canvas`, and its picture, when
 * a test asked for them (the page keeps the lists in its storage, which the render window shares).
 * Does nothing outside test builds.
 */
export function recordFrameHash(id: string, index: number, canvas: HTMLCanvasElement): void {
  if (!__ORD_TEST_HOOKS__) return;
  const snapshot = window.__ordTestExports?.exports[id];
  if (!snapshot) return;
  if (testAsksFor(HASH_FRAMES_KEY, index)) {
    const hash = hashCanvas(canvas);
    if (hash !== null) snapshot.frameHashes[index] = hash;
  }
  if (testAsksFor(HASH_HALVES_KEY, index)) {
    const read = readCanvas(canvas);
    if (read !== null) {
      const middle = read.width >> 1;
      snapshot.halves ??= {};
      snapshot.halves[index] = {
        left: hashColumns(read.pixels, read.width, 0, middle),
        right: hashColumns(read.pixels, read.width, middle, read.width),
      };
    }
  }
  if (testAsksFor(KEEP_FRAMES_KEY, index)) {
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
