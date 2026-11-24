/** Synthetic audio for tests: sine waves as samples or as a decoded sound. */

/** How a sine is made: `frequency` Hz at `amplitude` (default 1), `seconds` long or `frames` samples. */
export interface SineOptions {
  readonly sampleRate: number;
  readonly frequency: number;
  readonly amplitude?: number;
  /** The length in seconds (rounded to a whole number of samples); give this or `frames`. */
  readonly seconds?: number;
  /** The length in samples. */
  readonly frames?: number;
  /** The index of the first sample in the wave, so that a piece continues another. Default: 0. */
  readonly from?: number;
}

/** The samples of a sine wave. */
export function sine(options: SineOptions): Float32Array {
  const { sampleRate, frequency, amplitude = 1, from = 0 } = options;
  const length = options.frames ?? Math.round((options.seconds ?? 0) * sampleRate);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * (from + i)) / sampleRate);
  }
  return out;
}

/** A sine as a decoded sound with `channels` identical channels (default 2). */
export function sinePcm(options: SineOptions & { readonly channels?: number }): {
  sampleRate: number;
  channels: Float32Array[];
} {
  const wave = sine(options);
  return {
    sampleRate: options.sampleRate,
    channels: Array.from({ length: options.channels ?? 2 }, () => wave.slice()),
  };
}
