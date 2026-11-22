/**
 * The loudness of a mix, measured from the first block that differs from a mix measured before.
 * An edit of the time line changes the sound in one place; the blocks before it (a block is a
 * second of the mix) are the same sound, so the meter is taken from where it was at the first
 * block that is not, and the blocks after the change are not measured again either once the meter
 * is where it was for them (the filters forget a change within a few hundred milliseconds, and
 * from then on the state is the same, bit for bit, so are the powers that follow).
 *
 * What is found is exactly what a measure of the whole mix finds: the blocks are told apart by all
 * that their sound depends on (`blockSignature`), the render is started only where it gives the
 * same samples as one from the start (`BlockMixer.restartFrame`), and the meter's state is taken
 * and compared in full. What is kept of a measured mix (`MeasureRecord`) is about 100 KB for 22
 * minutes of sound and the text of its cues, which is about the size of the plan.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';
import { blockSignature, compareSignatures } from './block-signature.ts';
import type { BlockSignature } from './block-signature.ts';
import { LoudnessMeter, measurementOf, sameState } from './loudness.ts';
import type { LoudnessMeasurement, MeterCheckpoint } from './loudness.ts';
import type { CueSpan } from './mix-render.ts';
import type { MixPlan } from './mix-types.ts';
import { BLOCK_FRAMES, BlockMixer } from './mixer.ts';
import type { MixAssets, MixOptions } from './mixer.ts';

const MS_PER_FRAME = 1000 / EXPORT_SAMPLE_RATE;

/** What is kept of a mix that was measured: enough to measure one that differs a little from it. */
export interface MeasureRecord {
  readonly signature: BlockSignature;
  /** The meter at the start of each block (`checkpoints[b]`: the blocks before it measured). */
  readonly checkpoints: readonly MeterCheckpoint[];
  /** The largest absolute sample in each block. */
  readonly blockPeaks: Float64Array;
  /** The power of each 400 ms block of the mix. */
  readonly powers: Float64Array;
}

/**
 * The measured mixes the next measure may start from: the last few, the one used or made most
 * recently last.
 */
export class MeasureMemory {
  readonly #records: MeasureRecord[] = [];
  readonly #capacity: number;

  constructor(capacity: number) {
    this.#capacity = capacity;
  }

  /**
   * Keeps `record`; the one that was used or made the longest ago goes when there are too many.
   * A kept record of the very same mix is replaced, not kept twice: going back and forth between
   * two mixes must not push the others out.
   */
  keep(record: MeasureRecord): void {
    const same = this.#records.findIndex(
      (kept) =>
        kept.checkpoints.length === record.checkpoints.length &&
        compareSignatures(kept.signature, record.signature).first < 0,
    );
    if (same >= 0) this.#records.splice(same, 1);
    this.#records.push(record);
    while (this.#records.length > this.#capacity) this.#records.shift();
  }

  /** Marks `record` as used now. */
  touch(record: MeasureRecord): void {
    const at = this.#records.indexOf(record);
    if (at < 0) return;
    this.#records.splice(at, 1);
    this.#records.push(record);
  }

  /** The records, oldest first. */
  get records(): readonly MeasureRecord[] {
    return this.#records;
  }
}

/** The text of what a cue's sound depends on: the cue, and the digest of the file it plays. */
function cueKey(span: CueSpan, sources: ReadonlyMap<string, string>): string {
  const file = span.kind === 'music' ? 'song' : (span.cue as { sample: string }).sample;
  return `${span.kind}|${sources.get(file) ?? ''}|${JSON.stringify(span.cue)}`;
}

/** The record to start from: where the measure starts and how it differs from the new mix. */
interface Base {
  readonly record: MeasureRecord;
  /** The first block that is not the record's. */
  readonly from: number;
  /** The last block that is not the record's (-1: none). */
  readonly lastDifference: number;
  /** The record and the new mix are of one length: what follows the change can be the record's. */
  readonly sameLength: boolean;
}

export class IncrementalMeasure {
  readonly #mixer: BlockMixer;
  readonly #signature: BlockSignature;
  readonly #memory: MeasureMemory;
  readonly #base: Base | null;
  /** The first block that is measured: the ones before are the base's. */
  readonly #first: number;
  readonly #blocks: number;
  /** The frame the render starts at. */
  #start = 0;
  #meter: LoudnessMeter;
  /** The meter at the start of each block measured, by block. */
  readonly #checkpoints = new Map<number, MeterCheckpoint>();
  readonly #blockPeaks = new Map<number, number>();
  /** The block the measure goes on from in the base's record, once the meter is where it was there. */
  #joined: number | null = null;
  #result: LoudnessMeasurement | null = null;

  /**
   * Begins measuring `plan` as `assets` play it. `sources` are the digests of the files the plan
   * plays from (by URL; the song as `song`): a cue plays the same only from the same file.
   */
  constructor(
    plan: MixPlan,
    assets: MixAssets,
    sources: ReadonlyMap<string, string>,
    memory: MeasureMemory,
  ) {
    this.#mixer = new BlockMixer(plan, assets);
    this.#memory = memory;
    const frames = this.#mixer.length;
    this.#blocks = Math.ceil(frames / BLOCK_FRAMES);
    this.#signature = blockSignature(
      this.#mixer.cueSpans(),
      plan.master,
      frames,
      BLOCK_FRAMES,
      MS_PER_FRAME,
      (span) => cueKey(span, sources),
    );
    this.#base = this.#baseFor();
    // The last block is always measured: the record has no meter state for the end of a mix.
    this.#first = this.#base === null ? 0 : this.#base.from;
    this.#start = this.#mixer.restartFrame(this.#first * BLOCK_FRAMES);
    this.#mixer.startAt(this.#start);
    this.#meter =
      this.#base === null
        ? new LoudnessMeter(EXPORT_SAMPLE_RATE)
        : LoudnessMeter.resumed(
            EXPORT_SAMPLE_RATE,
            this.#base.record.checkpoints[this.#first]!,
            this.#base.record.powers,
          );
    if (this.#base !== null) this.#memory.touch(this.#base.record);
  }

  /** The record that leaves the least of the mix to be measured, if one leaves any off. */
  #baseFor(): Base | null {
    if (this.#blocks === 0) return null;
    let best: Base | null = null;
    for (const record of this.#memory.records) {
      const { first, last } = compareSignatures(this.#signature, record.signature);
      const there = record.checkpoints.length;
      // The first block that differs, or where the shorter of the two ends; the last block is
      // measured whatever (below), and the record has a state for the start of its blocks only.
      const from = Math.min(
        first < 0 ? Math.min(this.#blocks, there) : first,
        this.#blocks - 1,
        there - 1,
      );
      if (from <= 0) continue;
      if (best === null || from >= best.from) {
        best = { record, from, lastDifference: last, sameLength: there === this.#blocks };
      }
    }
    return best;
  }

  /** The frame the mix has to be given from: the sound before it is not read. */
  get startFrame(): number {
    return this.#start;
  }

  /** The frame the metering starts from (the render may start earlier): the blocks before it are the base's. */
  get measuredFrom(): number {
    return this.#first * BLOCK_FRAMES;
  }

  /** The frames in the mix. */
  get length(): number {
    return this.#mixer.length;
  }

  /** The frame the next block starts at. */
  get position(): number {
    return this.#mixer.position;
  }

  /** The loudness, once the whole mix is measured (`run` until it is); null until then. */
  get result(): LoudnessMeasurement | null {
    return this.#result;
  }

  /**
   * Mixes and measures blocks while the position is below `until` (a frame), as `BlockMixer.run`
   * does, and ends early when the rest of the mix is the base's. When the whole mix is measured
   * `result` is set, and the record is kept for the next measure.
   */
  async run(options: MixOptions & { until?: number } = {}): Promise<void> {
    await this.#mixer.run((block, at) => this.#measure(block, at), {
      ...options,
      stop: () => this.#result !== null || this.#joined !== null,
    });
    if (
      this.#result === null &&
      (this.#joined !== null || this.#mixer.position >= this.#mixer.length)
    ) {
      this.#finish();
    }
  }

  #measure(block: { sampleRate: number; channels: readonly Float32Array[] }, at: number): void {
    const b = at / BLOCK_FRAMES;
    // The blocks before the first are mixed to bring the mix to where it is not rendered from the start; not measured.
    if (b < this.#first) return;
    if (b === this.#first) this.#checkpoints.set(b, this.#meter.checkpoint());
    this.#blockPeaks.set(b, this.#meter.add(block));
    const next = b + 1;
    if (next >= this.#blocks) return;
    const here = this.#meter.checkpoint();
    this.#checkpoints.set(next, here);
    const base = this.#base;
    if (base?.sameLength && next > base.lastDifference) {
      // From here the mix is the base's: if the meter is where the base's was, so is what follows.
      if (sameState(here, base.record.checkpoints[next]!)) this.#joined = next;
    }
  }

  #finish(): void {
    const base = this.#base;
    const joined = this.#joined;
    const blocks = this.#blocks;
    const peaks = new Float64Array(blocks);
    const states: Float64Array[] = [];
    const counts: number[] = [];
    for (let b = 0; b < blocks; b++) {
      // The blocks before the first and from where the measure joined the base's are the base's.
      const mine = b >= this.#first && (joined === null || b < joined);
      const from = mine ? null : base!.record;
      peaks[b] = from === null ? this.#blockPeaks.get(b)! : from.blockPeaks[b]!;
      const checkpoint = from === null ? this.#checkpoints.get(b)! : from.checkpoints[b]!;
      states.push(checkpoint.state);
      counts.push(checkpoint.blocks);
    }
    // What is known of the peak at each block is of the mix as it is now, not of the base's.
    const checkpoints: MeterCheckpoint[] = [];
    let running = 0;
    for (let b = 0; b < blocks; b++) {
      checkpoints.push({ state: states[b]!, blocks: counts[b]!, peak: running });
      running = Math.max(running, peaks[b]!);
    }
    let powers: number[] = this.#meter.blockPowers as number[];
    let peak = this.#meter.peak;
    if (joined !== null) {
      const rest = base!.record;
      powers = [...powers, ...rest.powers.subarray(rest.checkpoints[joined]!.blocks)];
      for (let b = joined; b < blocks; b++) peak = Math.max(peak, rest.blockPeaks[b]!);
    }
    this.#result = measurementOf(powers as number[], peak);
    this.#memory.keep({
      signature: this.#signature,
      checkpoints,
      blockPeaks: peaks,
      powers: Float64Array.from(powers),
    });
  }
}
