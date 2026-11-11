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
 * Long songs: a 10-minute video is about 230 MB of float PCM; the mixer works in blocks of one
 * second and reports progress after each.
 */

import { EXPORT_AUDIO_CHANNELS, EXPORT_SAMPLE_RATE } from '@ord/core';
import { MixRenderer } from './mix-render.ts';
import type { MixPlan, MixSound, Pcm } from './mix-types.ts';

/** Frames mixed between progress reports: one second. */
const BLOCK_FRAMES = EXPORT_SAMPLE_RATE;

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

/** Mixes `plan` into 48 kHz stereo. */
export async function mix(
  plan: MixPlan,
  assets: MixAssets,
  options: MixOptions = {},
): Promise<Pcm> {
  const { onProgress, signal } = options;
  signal?.throwIfAborted();
  const renderer = new MixRenderer(plan, assets);
  const channels = Array.from(
    { length: EXPORT_AUDIO_CHANNELS },
    () => new Float32Array(renderer.length),
  );
  while (renderer.position < renderer.length) {
    const at = renderer.position;
    await assets.prepare?.(
      (at * 1000) / EXPORT_SAMPLE_RATE,
      ((at + BLOCK_FRAMES) * 1000) / EXPORT_SAMPLE_RATE,
    );
    signal?.throwIfAborted();
    const block = renderer.render(BLOCK_FRAMES);
    channels[0]!.set(block[0], at);
    channels[1]!.set(block[1], at);
    onProgress?.(renderer.position / renderer.length);
    // Let the page breathe (and an abort arrive) between blocks.
    await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
  }
  if (renderer.length === 0) onProgress?.(1);
  return { sampleRate: EXPORT_SAMPLE_RATE, channels };
}
