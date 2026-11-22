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
/**
 * A filter state smaller than this is set to 0 at the end of each hop. After a loud stretch the
 * filters ring out towards 0 and, left alone, pass through the subnormal numbers on the way,
 * which the processor computes with ten times slower than normal ones: a click track, loud for
 * a moment and silent for the rest, took eight times as long to measure as noise. What is cut is
 * a tail whose energy is below 1e-200: in a hop that is silent the block is far under the
 * absolute gate (-70 LUFS) and left out whatever its power, and in a hop with any content the tail
 * is far below what a double adds to a sum of 16 digits. So the measure does not change, and
 * the decay is cut short long before the subnormal range (below 1e-307).
 */
const NEGLIGIBLE_STATE = 1e-100;
/** The numbers a channel's filter history holds: the inputs, and the outputs of the two stages. */
const FILTER_VALUES = 6;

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

/** Per-channel state of the K-weighting filter and of the hop being summed. */
interface ChannelState {
  // Direct form I history, in double precision.
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
  /** Sum of the squared weighted samples of the hop under way. */
  sum: number;
}

function loudnessOf(meanSquare: number): number {
  return LOUDNESS_OFFSET + 10 * Math.log10(meanSquare);
}

/**
 * Where a meter is at the end of a hop (see `LoudnessMeter.checkpoint`): all that the rest of
 * the measure depends on, and what is known of the measure so far.
 */
export interface MeterCheckpoint {
  /**
   * The state that the sound still to come is measured from: the energies of the last hops and
   * the filters' history. Two meters at the same place in a mix whose `state` is the same
   * measure the rest of it the same, bit for bit.
   */
  readonly state: Float64Array;
  /** How many 400 ms blocks are complete. */
  readonly blocks: number;
  /** The largest absolute sample so far. */
  readonly peak: number;
}

/** Whether two checkpoints at the same place of a mix leave the rest of it to be measured alike. */
export function sameState(a: MeterCheckpoint, b: MeterCheckpoint): boolean {
  if (a.state.length !== b.state.length) return false;
  for (let i = 0; i < a.state.length; i++) if (a.state[i] !== b.state[i]) return false;
  return true;
}

/** The loudness given by the power of the 400 ms blocks of a mix, the gates applied, and its peak. */
export function measurementOf(blocks: readonly number[], samplePeak: number): LoudnessMeasurement {
  const absolute = blocks.filter((power) => loudnessOf(power) > ABSOLUTE_GATE_LUFS);
  if (absolute.length === 0) return { integratedLufs: Number.NEGATIVE_INFINITY, samplePeak };
  const relativeGate = loudnessOf(mean(absolute)) + RELATIVE_GATE_LU;
  const gated = absolute.filter((power) => loudnessOf(power) > relativeGate);
  return { integratedLufs: loudnessOf(mean(gated)), samplePeak };
}

/**
 * Measures the loudness of a mix that arrives in blocks of any length: `add` each block in
 * order, then `finish`. The result is exactly that of the whole mix in one piece, wherever the
 * blocks are cut: the filter's history, the hop under way and the peak all carry across blocks,
 * and every sum is made in the same order. Memory is the 400 ms block powers (about 36,000
 * numbers an hour), not the sound.
 *
 * The last, partial hop is left out of the measure: no block can include it.
 */
export class LoudnessMeter {
  readonly #hop: number;
  readonly #blockLength: number;
  readonly #filters: readonly [Biquad, Biquad];
  #states: ChannelState[] = [];
  /** Frames of the hop under way that are summed already (the same in every channel). */
  #filled = 0;
  /** The energies (all channels added) of the last `HOPS_PER_BLOCK` hops, oldest first. */
  #recent: number[] = [];
  /** The power of each complete 400 ms block so far. */
  #blocks: number[] = [];
  #peak = 0;
  /** The largest absolute sample of the piece being added. */
  #pieceMax = 0;

  constructor(sampleRate: number) {
    this.#hop = Math.round((sampleRate * BLOCK_SECONDS) / HOPS_PER_BLOCK);
    this.#blockLength = this.#hop * HOPS_PER_BLOCK;
    this.#filters = kWeightingFilters(sampleRate);
  }

  /**
   * The meter as it was at `checkpoint`, which was taken of a meter at the same sample rate
   * after it had been given the first `checkpoint.blocks` powers of `blocks` (more may be given:
   * the rest are not looked at).
   */
  static resumed(
    sampleRate: number,
    checkpoint: MeterCheckpoint,
    blocks: ArrayLike<number>,
  ): LoudnessMeter {
    const meter = new LoudnessMeter(sampleRate);
    const { state } = checkpoint;
    const recent = state[0]!;
    meter.#recent = Array.from(state.subarray(1, 1 + recent));
    const channels = (state.length - 1 - recent) / FILTER_VALUES;
    meter.#states = Array.from({ length: channels }, (_, c) => {
      const at = 1 + recent + c * FILTER_VALUES;
      const [x1, x2, y1, y2, z1, z2] = state.subarray(at, at + FILTER_VALUES);
      return { x1: x1!, x2: x2!, y1: y1!, y2: y2!, z1: z1!, z2: z2!, sum: 0 };
    });
    meter.#blocks = Array.from({ length: checkpoint.blocks }, (_, i) => blocks[i]!);
    meter.#peak = checkpoint.peak;
    return meter;
  }

  /**
   * The meter's place now, for `resumed` and `sameState`. Only at the end of a hop (a piece
   * added that ends on one), where no part of a hop is held.
   */
  checkpoint(): MeterCheckpoint {
    if (this.#filled !== 0) throw new Error('A checkpoint is taken at the end of a hop.');
    const recent = this.#recent.length;
    const state = new Float64Array(1 + recent + this.#states.length * FILTER_VALUES);
    state[0] = recent;
    state.set(this.#recent, 1);
    this.#states.forEach((s, c) => {
      state.set([s.x1, s.x2, s.y1, s.y2, s.z1, s.z2], 1 + recent + c * FILTER_VALUES);
    });
    return { state, blocks: this.#blocks.length, peak: this.#peak };
  }

  /** The power of each complete 400 ms block so far (the meter keeps the array: do not change it). */
  get blockPowers(): readonly number[] {
    return this.#blocks;
  }

  /** The largest absolute sample so far. */
  get peak(): number {
    return this.#peak;
  }

  /**
   * The next piece of the mix: the same channels as the pieces before, all of one length.
   * Returns the largest absolute sample of the piece.
   */
  add(block: Pcm): number {
    if (this.#states.length === 0) {
      this.#states = block.channels.map(() => ({
        x1: 0,
        x2: 0,
        y1: 0,
        y2: 0,
        z1: 0,
        z2: 0,
        sum: 0,
      }));
    }
    // The energy of each hop that ends in this block, per channel.
    this.#pieceMax = 0;
    const ended = block.channels.map((channel, c) => this.#filter(channel, this.#states[c]!));
    const hops = ended[0]?.length ?? 0;
    for (let k = 0; k < hops; k++) {
      // Channel weights are 1 for left and right (and for a mono mix).
      let energy = ended[0]![k]!;
      for (let c = 1; c < ended.length; c++) energy += ended[c]![k]!;
      this.#pushHop(energy);
    }
    this.#filled = (this.#filled + (block.channels[0]?.length ?? 0)) % this.#hop;
    this.#peak = Math.max(this.#peak, this.#pieceMax);
    return this.#pieceMax;
  }

  /**
   * Filters `channel` and returns the sum of squares of each hop that is complete by its end;
   * also takes the peak.
   */
  #filter(channel: Float32Array, state: ChannelState): number[] {
    const [f, g] = this.#filters;
    const hop = this.#hop;
    const out: number[] = [];
    let { x1, x2, y1, y2, z1, z2, sum } = state;
    let filled = this.#filled;
    let peak = this.#pieceMax;
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i]!;
      const magnitude = Math.abs(x);
      if (magnitude > peak) peak = magnitude;
      const y = f.b0 * x + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
      x2 = x1;
      x1 = x;
      const z = g.b0 * y + g.b1 * y1 + g.b2 * y2 - g.a1 * z1 - g.a2 * z2;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      sum += z * z;
      if (++filled === hop) {
        out.push(sum);
        sum = 0;
        filled = 0;
        // See `NEGLIGIBLE_STATE`. At a hop's end, so that it does not depend on how the mix is cut.
        if (Math.abs(y1) < NEGLIGIBLE_STATE) y1 = 0;
        if (Math.abs(y2) < NEGLIGIBLE_STATE) y2 = 0;
        if (Math.abs(z1) < NEGLIGIBLE_STATE) z1 = 0;
        if (Math.abs(z2) < NEGLIGIBLE_STATE) z2 = 0;
      }
    }
    Object.assign(state, { x1, x2, y1, y2, z1, z2, sum });
    this.#pieceMax = peak;
    return out;
  }

  /** Takes the energy of a hop that is complete; a block is complete with every fourth. */
  #pushHop(energy: number): void {
    this.#recent.push(energy);
    if (this.#recent.length > HOPS_PER_BLOCK) this.#recent.shift();
    if (this.#recent.length < HOPS_PER_BLOCK) return;
    let sum = 0;
    for (const hop of this.#recent) sum += hop;
    this.#blocks.push(sum / this.#blockLength);
  }

  /** The loudness of everything added: the two gates are applied here. */
  finish(): LoudnessMeasurement {
    return measurementOf(this.#blocks, this.#peak);
  }
}

/** How many hops of sound are added to the meter between two steps (one second at 48 kHz). */
const HOPS_PER_STEP = 10;

/** The loudness of `pcm` as steps: a generator that yields now and then and returns the measure. */
function* measureSteps(pcm: Pcm): Generator<void, LoudnessMeasurement, void> {
  const meter = new LoudnessMeter(pcm.sampleRate);
  const step =
    Math.max(1, Math.round((pcm.sampleRate * BLOCK_SECONDS) / HOPS_PER_BLOCK)) * HOPS_PER_STEP;
  const frames = pcm.channels[0]?.length ?? 0;
  for (let start = 0; start < frames; start += step) {
    meter.add({
      sampleRate: pcm.sampleRate,
      channels: pcm.channels.map((channel) => channel.subarray(start, start + step)),
    });
    yield;
  }
  return meter.finish();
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

/**
 * Finishes a mix by the master bus, in place: scaled to the bus's target loudness when it
 * normalises (never so far that the peak goes over the ceiling), written as it is otherwise.
 * `known` is the mix's loudness when it is known already (the preview measured it): the mix is
 * not measured again then. Returns what the normalising did (null when the bus does not
 * normalise).
 *
 * @internal The export finishes the mix in blocks (`mixFinished`); this is the whole mix's
 * reference, which the tests compare it to.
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
