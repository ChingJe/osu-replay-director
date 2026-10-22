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

import type { MixPlan, Pcm } from './mix-plan.ts';

/** The decoded audio a plan refers to (decoded at 48 kHz by the page, or at their own rate). */
export interface MixAssets {
  /** The song; null when the beatmap has no audio (the music cues are then silent). */
  readonly music: Pcm | null;
  /** Every sample of `SoundCue.sample`, by key; a missing key is silent. */
  readonly samples: ReadonlyMap<string, Pcm>;
}

export interface MixOptions {
  /** 0–1 after each block. */
  onProgress?: (fraction: number) => void;
  /** Aborting rejects with the signal's reason. */
  signal?: AbortSignal;
}

/** Mixes `plan` into 48 kHz stereo. */
export function mix(plan: MixPlan, assets: MixAssets, options?: MixOptions): Promise<Pcm> {
  void plan;
  void assets;
  void options;
  return Promise.reject(new Error('not implemented'));
}

/** The fast-forward whoosh: `durationMs` of filtered noise with a soft swell, at -18 dBFS peak, 48 kHz mono. Deterministic (seeded). */
export function whoosh(durationMs: number): Float32Array {
  void durationMs;
  throw new Error('not implemented');
}
