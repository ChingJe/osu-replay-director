/**
 * Loudness of a mix and the gain that normalises it, by ITU-R BS.1770-4 (the measure YouTube's
 * -14 LUFS refers to): K-weighting (the standard's two biquads, coefficients computed for the
 * sample rate), mean square per channel over 400 ms blocks overlapping by 75 %, channel weights
 * 1 (left, right), then the absolute gate at -70 LUFS and the relative gate 10 LU below the
 * loudness of the blocks above the absolute gate. Checked against the standard's reference
 * signals: a 997 Hz sine at -20 dBFS on both channels reads -20.0 ± 0.1 LUFS (the standard gives -3.01 LKFS for one channel at 0 dBFS).
 */

import type { MasterBus } from '@ord/core/edit';
import type { Pcm } from './mix-types.ts';

export interface LoudnessMeasurement {
  /** Integrated loudness, LUFS; `-Infinity` for silence (every block gated out). */
  integratedLufs: number;
  /** Largest absolute sample value (linear, 1 = full scale). */
  samplePeak: number;
}

/** Loudness of one 400 ms block before the gates, LUFS: the standard's -0.691 offset. */
const LOUDNESS_OFFSET = -0.691;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
const BLOCK_SECONDS = 0.4;
/** Blocks start every quarter block (75 % overlap). */
const HOPS_PER_BLOCK = 4;
const DEFAULT_CEILING_DBFS = -1;

interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/**
 * The two stages of the K-weighting filter at `sampleRate`: a high shelf (+4 dB above about
 * 1.7 kHz, modelling the head) and a high pass (about 38 Hz, the revised low-frequency
 * B-curve). The analogue prototypes are those the standard's 48 kHz coefficients were made
 * from, mapped by the bilinear transform, so at 48 kHz they give the standard's table.
 */
export function kWeightingFilters(sampleRate: number): readonly [Biquad, Biquad] {
  const shelfK = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
  const shelfQ = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  const shelfA0 = 1 + shelfK / shelfQ + shelfK * shelfK;
  const shelf: Biquad = {
    b0: (vh + (vb * shelfK) / shelfQ + shelfK * shelfK) / shelfA0,
    b1: (2 * (shelfK * shelfK - vh)) / shelfA0,
    b2: (vh - (vb * shelfK) / shelfQ + shelfK * shelfK) / shelfA0,
    a1: (2 * (shelfK * shelfK - 1)) / shelfA0,
    a2: (1 - shelfK / shelfQ + shelfK * shelfK) / shelfA0,
  };
  const passK = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
  const passQ = 0.5003270373238773;
  const passA0 = 1 + passK / passQ + passK * passK;
  const highPass: Biquad = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (passK * passK - 1)) / passA0,
    a2: (1 - passK / passQ + passK * passK) / passA0,
  };
  return [shelf, highPass];
}

/** How many hops of a channel are filtered between two steps (two seconds of sound at 48 kHz). */
const HOPS_PER_STEP = 20;

/**
 * Sum of the squared K-weighted samples of `channel` per hop of `hop` samples (the last, partial
 * hop is left out: no block can include it). A generator: it yields after every
 * `HOPS_PER_STEP` hops, so that a caller that must not block for long can go on later, and
 * returns the sums.
 */
function* weightedHopEnergy(
  channel: Float32Array,
  filters: readonly [Biquad, Biquad],
  hop: number,
): Generator<void, Float64Array, void> {
  const [f, g] = filters;
  const hops = Math.floor(channel.length / hop);
  const energy = new Float64Array(hops);
  // Direct form I, in double precision.
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let z1 = 0;
  let z2 = 0;
  for (let h = 0; h < hops; h++) {
    let sum = 0;
    const end = (h + 1) * hop;
    for (let i = h * hop; i < end; i++) {
      const x = channel[i]!;
      const y = f.b0 * x + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
      x2 = x1;
      x1 = x;
      const z = g.b0 * y + g.b1 * y1 + g.b2 * y2 - g.a1 * z1 - g.a2 * z2;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      sum += z * z;
    }
    energy[h] = sum;
    if ((h + 1) % HOPS_PER_STEP === 0) yield;
  }
  return energy;
}

function loudnessOf(meanSquare: number): number {
  return LOUDNESS_OFFSET + 10 * Math.log10(meanSquare);
}

/** The loudness of `pcm` as steps: a generator that yields now and then and returns the measure. */
function* measureSteps(pcm: Pcm): Generator<void, LoudnessMeasurement, void> {
  let samplePeak = 0;
  for (const channel of pcm.channels) {
    for (let i = 0; i < channel.length; i++) {
      const value = Math.abs(channel[i]!);
      if (value > samplePeak) samplePeak = value;
    }
    yield;
  }

  const hop = Math.round((pcm.sampleRate * BLOCK_SECONDS) / HOPS_PER_BLOCK);
  const blockLength = hop * HOPS_PER_BLOCK;
  const filters = kWeightingFilters(pcm.sampleRate);
  // Channel weights are 1 for left and right (and for a mono mix).
  let hopEnergy: Float64Array | null = null;
  for (const channel of pcm.channels) {
    const energy = yield* weightedHopEnergy(channel, filters, hop);
    if (hopEnergy === null) hopEnergy = energy;
    else for (let h = 0; h < energy.length; h++) hopEnergy[h]! += energy[h]!;
  }
  const hops = hopEnergy?.length ?? 0;
  const blocks: number[] = [];
  for (let start = 0; start + HOPS_PER_BLOCK <= hops; start++) {
    let sum = 0;
    for (let h = start; h < start + HOPS_PER_BLOCK; h++) sum += hopEnergy![h]!;
    blocks.push(sum / blockLength);
  }

  const absolute = blocks.filter((power) => loudnessOf(power) > ABSOLUTE_GATE_LUFS);
  if (absolute.length === 0) return { integratedLufs: Number.NEGATIVE_INFINITY, samplePeak };
  const relativeGate = loudnessOf(mean(absolute)) + RELATIVE_GATE_LU;
  const gated = absolute.filter((power) => loudnessOf(power) > relativeGate);
  return { integratedLufs: loudnessOf(mean(gated)), samplePeak };
}

export function measureLoudness(pcm: Pcm): LoudnessMeasurement {
  const steps = measureSteps(pcm);
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

function mean(values: readonly number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/** How much work the guess does before it gives the thread back, ms. */
const SLICE_MS = 8;

/** How much of a song `estimateLoudnessAsync` listens to, seconds. */
const ESTIMATE_SECONDS = 120;

/** The first two minutes of `song`, as a mix to measure. */
function estimateOf(song: Pcm): Pcm {
  const frames = Math.round(song.sampleRate * ESTIMATE_SECONDS);
  return { sampleRate: song.sampleRate, channels: song.channels.map((c) => c.subarray(0, frames)) };
}

/**
 * A quick guess at the loudness of a mix from its song alone: the loudness of the song's first
 * two minutes at full volume. The song is most of what a mix sounds like, so the gain from it is
 * near the one of the whole mix, and the preview can play at it while the whole mix is measured.
 * It is worked out without holding the thread for long: `pause` is awaited after every
 * `SLICE_MS` of work, which lets the messages and the timers of the thread be handled.
 */
export async function estimateLoudnessAsync(
  song: Pcm,
  pause: () => Promise<void>,
  now: () => number = () => performance.now(),
): Promise<LoudnessMeasurement> {
  const steps = measureSteps(estimateOf(song));
  let since = now();
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
    // The thread is given back once a slice of work has passed, not after every step.
    if (now() - since >= SLICE_MS) {
      await pause();
      since = now();
    }
  }
}

/** What normalising a measured mix to a target does: the gain, and the level it reaches. */
export interface NormalizationResult {
  /** The linear gain: the one that reaches the target, lowered if the peak would pass the ceiling. */
  gain: number;
  /** The loudness after the gain, LUFS; `-Infinity` for silence. */
  reachedLufs: number;
  /** The peak ceiling held the gain back: the target is not reached. */
  limited: boolean;
}

/** Below this many LU short of the target, the level counts as not reached (shown to a tenth). */
const REACHED_TOLERANCE_LU = 0.05;

/**
 * The gain that brings `measure` to `targetLufs`, lowered so that the sample peak stays at or
 * below `ceilingDbfs` (-1 by default), with the level it reaches (the measured loudness plus the
 * gain; nothing is measured again). 1 for silence. A mix that is louder than the target is turned
 * down the same way.
 */
export function normalizationResult(
  measure: LoudnessMeasurement,
  targetLufs: number,
  ceilingDbfs: number = DEFAULT_CEILING_DBFS,
): NormalizationResult {
  if (!Number.isFinite(measure.integratedLufs)) {
    return { gain: 1, reachedLufs: measure.integratedLufs, limited: false };
  }
  const wanted = 10 ** ((targetLufs - measure.integratedLufs) / 20);
  const ceiling = 10 ** (ceilingDbfs / 20);
  const gain = measure.samplePeak > 0 ? Math.min(wanted, ceiling / measure.samplePeak) : wanted;
  const reachedLufs = measure.integratedLufs + 20 * Math.log10(gain);
  return { gain, reachedLufs, limited: reachedLufs < targetLufs - REACHED_TOLERANCE_LU };
}

/** The linear gain of `normalizationResult`. */
export function normalizationGain(
  measure: LoudnessMeasurement,
  targetLufs: number,
  ceilingDbfs: number = DEFAULT_CEILING_DBFS,
): number {
  return normalizationResult(measure, targetLufs, ceilingDbfs).gain;
}

/** The line that says a finished mix fell short of its target because of the peak ceiling. */
export function peakLimitedNote(reachedLufs: number, targetLufs: number): string {
  return `Loudness reached ${formatLufs(reachedLufs)} LUFS, not ${formatLufs(targetLufs)}: limited by the ${formatLufs(DEFAULT_CEILING_DBFS)} dBFS peak ceiling.`;
}

function formatLufs(value: number): string {
  return Number(value.toFixed(1)).toString();
}

/**
 * Finishes a mix by the master bus, in place: scaled to the bus's target loudness when it
 * normalises (never so far that the peak goes over the ceiling), written as it is otherwise.
 * `known` is the mix's loudness when it is known already (the preview measured it): the mix is
 * not measured again then. Returns what the normalising did (null when the bus does not
 * normalise).
 */
export function finishMix(
  pcm: Pcm,
  master: Pick<MasterBus, 'normalize' | 'targetLufs'>,
  known: LoudnessMeasurement | null = null,
): NormalizationResult | null {
  if (!master.normalize) return null;
  const result = normalizationResult(known ?? measureLoudness(pcm), master.targetLufs);
  const { gain } = result;
  if (gain === 1) return result;
  for (const channel of pcm.channels) {
    for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
  }
  return result;
}
