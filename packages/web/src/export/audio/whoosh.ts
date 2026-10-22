/**
 * The fast-forward whoosh, made by the program rather than taken from a sample file: white noise
 * from a seeded generator through a band-pass filter whose centre sweeps up and back down, under
 * a soft swell, scaled to a fixed peak.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';

/** Peak of the whoosh, dBFS. */
const WHOOSH_PEAK_DBFS = -18;
/** The filter's centre sweeps from the low frequency to the high one in the middle and back, Hz. */
const SWEEP_LOW_HZ = 300;
const SWEEP_HIGH_HZ = 2800;
/** Bandwidth of the filter, as its Q. */
const FILTER_Q = 1.2;
const SEED = 0x5eed_1234;

/** A small seeded generator (mulberry32): the same numbers on every computer. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The fast-forward whoosh: `durationMs` of filtered noise with a soft swell, at -18 dBFS peak, 48 kHz mono. Deterministic (seeded). */
export function whoosh(durationMs: number): Float32Array {
  const length = Math.max(0, Math.round((durationMs * EXPORT_SAMPLE_RATE) / 1000));
  const out = new Float32Array(length);
  if (length === 0) return out;
  const next = random(SEED);
  // A state-variable filter: its band-pass output.
  let low = 0;
  let band = 0;
  let peak = 0;
  const values = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const u = length === 1 ? 0.5 : i / (length - 1);
    const swell = Math.sin(Math.PI * u) ** 2;
    const centre = SWEEP_LOW_HZ + (SWEEP_HIGH_HZ - SWEEP_LOW_HZ) * Math.sin(Math.PI * u);
    const f = 2 * Math.sin((Math.PI * centre) / EXPORT_SAMPLE_RATE);
    const noise = 2 * next() - 1;
    const high = noise - low - band / FILTER_Q;
    band += f * high;
    low += f * band;
    const value = band * swell;
    values[i] = value;
    peak = Math.max(peak, Math.abs(value));
  }
  const scale = peak > 0 ? 10 ** (WHOOSH_PEAK_DBFS / 20) / peak : 0;
  for (let i = 0; i < length; i++) out[i] = values[i]! * scale;
  return out;
}
