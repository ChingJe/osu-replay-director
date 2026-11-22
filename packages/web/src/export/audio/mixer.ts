/**
 * Renders a `MixPlan` into PCM: 48 kHz stereo (`EXPORT_SAMPLE_RATE`, `EXPORT_AUDIO_CHANNELS`), float,
 * exactly `durationMs` long (rounded to the sample). Deterministic: the same plan and assets give
 * the same samples on every computer.
 *
 * - Music cues are rendered with `MusicRenderer` (WSOLA time-stretch and cubic resampling, as
 *   the player) from the decoded song; a wind-down cue resamples with a falling rate.
 * - Samples are resampled to 48 kHz once (cubic), then mixed at their cue's gain; loops repeat
 *   the sample without gaps and follow their rate curve (linear interpolation between steps).
 * - Mono sources play on both channels; sources with more than two channels use their first two.
 * - Gain curves are applied per sample (straight lines between their points).
 * - No limiter and no clipping: values may exceed ±1 until normalisation (`loudness.ts`) scales
 *   the mix; the encoders clamp after that.
 *
 * Long mixes: `mixBlocks` works in blocks of one second and holds only the block under way;
 * `mix` joins them for short mixes. Progress is reported after each block.
 */

import { EXPORT_AUDIO_CHANNELS, EXPORT_SAMPLE_RATE } from '@ord/core';
import { MixRenderer } from './mix-render.ts';
import type { CueSpan } from './mix-render.ts';
import type { MixPlan, MixSound, Pcm } from './mix-types.ts';

/** Frames mixed between progress reports: one second. */
export const BLOCK_FRAMES = EXPORT_SAMPLE_RATE;

/** How long the mix works before it gives the thread back, ms. */
const SLICE_MS = 8;

/**
 * Lets the messages and the timers of the thread be handled before the mix goes on. A message and
 * not a timer: timers nested more than five deep are held back to 4 ms each, a block of the mix is
 * a couple of milliseconds of work, and a timer between blocks made a mix of 22 minutes wait more
 * than five seconds for nothing.
 */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/** The decoded audio a plan refers to (decoded at 48 kHz by the page, or at their own rate). */
export interface MixAssets {
  /** The song; null when the beatmap has no audio (the music cues are then silent). */
  readonly music: Pcm | null;
  /** Every sample of `SoundCue.sample`, by key; a missing key is silent. */
  readonly samples: ReadonlyMap<string, MixSound>;
  /**
   * Called before each block with the video times it covers (ms): the sounds that are read a
   * window at a time are filled for it. Absent when every sound is whole.
   */
  prepare?(from: number, to: number): Promise<void>;
}

export interface MixOptions {
  /** 0–1 after each block. */
  onProgress?: (fraction: number) => void;
  /** Aborting rejects with the signal's reason. */
  signal?: AbortSignal;
}

/** Takes a block of the mix: its frames start at frame `at` of the mix. */
export type BlockHandler = (block: Pcm, at: number) => void | Promise<void>;

/**
 * A mix rendered a block (one second) at a time, which can be paused between blocks: `run` mixes
 * up to a frame and a later `run` goes on from there. The memory held is the renderer's, not the
 * mix.
 */
export class BlockMixer {
  readonly #renderer: MixRenderer;
  readonly #assets: MixAssets;

  constructor(plan: MixPlan, assets: MixAssets) {
    this.#renderer = new MixRenderer(plan, assets);
    this.#assets = assets;
  }

  /** The length of the mix, in frames. */
  get length(): number {
    return this.#renderer.length;
  }

  /** The frame the next block starts at. */
  get position(): number {
    return this.#renderer.position;
  }

  /** The cues that sound, as the renderer adds them up (see `MixRenderer.cueSpans`). */
  cueSpans(): CueSpan[] {
    return this.#renderer.cueSpans();
  }

  /**
   * The block start at or before `frame` that the mix can be started from, with the same sound
   * from `frame` on as when it is rendered from the start.
   */
  restartFrame(frame: number): number {
    return this.#renderer.restartFrame(frame, BLOCK_FRAMES);
  }

  /** Starts the mix at `frame`, one `restartFrame` gave, before any block is mixed. */
  startAt(frame: number): void {
    this.#renderer.startAt(frame);
  }

  /**
   * Mixes blocks and hands each to `onBlock` (awaited before the next is mixed) while the
   * position is below `until` (a frame; the whole mix by default), and `stop` (asked before each
   * block) does not say to stop. The block that crosses `until` is mixed whole. Progress is the
   * position over the mix's length.
   */
  async run(
    onBlock: BlockHandler,
    options: MixOptions & { until?: number; stop?: () => boolean } = {},
  ): Promise<void> {
    const { onProgress, signal, until = Number.POSITIVE_INFINITY, stop } = options;
    const renderer = this.#renderer;
    signal?.throwIfAborted();
    let sliceStart = performance.now();
    while (renderer.position < renderer.length && renderer.position < until && stop?.() !== true) {
      const at = renderer.position;
      await this.#assets.prepare?.(
        (at * 1000) / EXPORT_SAMPLE_RATE,
        ((at + BLOCK_FRAMES) * 1000) / EXPORT_SAMPLE_RATE,
      );
      signal?.throwIfAborted();
      const block = renderer.render(BLOCK_FRAMES);
      await onBlock({ sampleRate: EXPORT_SAMPLE_RATE, channels: block }, at);
      onProgress?.(renderer.position / renderer.length);
      // Let the thread breathe (and an abort arrive) now and then.
      if (performance.now() - sliceStart >= SLICE_MS) {
        await nextTask();
        sliceStart = performance.now();
      }
      signal?.throwIfAborted();
    }
    if (renderer.length === 0) onProgress?.(1);
  }
}

/**
 * Mixes `plan` as 48 kHz stereo blocks of one second (the last is shorter), handing each to
 * `onBlock` as it is made: no more than a block of the mix is held, however long it is. The
 * blocks are those `mix` joins.
 */
export async function mixBlocks(
  plan: MixPlan,
  assets: MixAssets,
  onBlock: BlockHandler,
  options: MixOptions = {},
): Promise<void> {
  await new BlockMixer(plan, assets).run(onBlock, options);
}

/**
 * Mixes `plan` into 48 kHz stereo, whole: for short mixes.
 * @internal Only tests join the blocks; the export and the preview hold no more than a block.
 */
export async function mix(
  plan: MixPlan,
  assets: MixAssets,
  options: MixOptions = {},
): Promise<Pcm> {
  const mixer = new BlockMixer(plan, assets);
  const channels = Array.from(
    { length: EXPORT_AUDIO_CHANNELS },
    () => new Float32Array(mixer.length),
  );
  await mixer.run((block, at) => {
    channels[0]!.set(block.channels[0]!, at);
    channels[1]!.set(block.channels[1]!, at);
  }, options);
  return { sampleRate: EXPORT_SAMPLE_RATE, channels };
}
