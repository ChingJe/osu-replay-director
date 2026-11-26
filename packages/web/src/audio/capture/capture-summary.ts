/**
 * What the diagnostic capture says of the samples it kept: the level of every 10 ms, and the
 * blocks that are much louder than the sound around them (a burst nobody asked for).
 */

/** The level of every block of 10 ms: RMS and peak of both channels together. */
export function blockLevels(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): { rms: number[]; peak: number[] } {
  const block = Math.round(sampleRate / 100);
  const rms: number[] = [];
  const peak: number[] = [];
  for (let at = 0; at + block <= left.length; at += block) {
    let sum = 0;
    let top = 0;
    for (let k = at; k < at + block; k++) {
      sum += left[k]! * left[k]! + right[k]! * right[k]!;
      top = Math.max(top, Math.abs(left[k]!), Math.abs(right[k]!));
    }
    rms.push(Math.sqrt(sum / (2 * block)));
    peak.push(top);
  }
  return { rms, peak };
}

/** How far above the median of the sound around a block it must be to count, dB. */
export const BURST_DB = 6;
/** Blocks each side of one that make "the surrounding 2 s". */
const AROUND_BLOCKS = 100;
/** The quietest a median is taken to be (-80 dBFS): a block over silence is judged against this. */
const MEDIAN_FLOOR = 1e-4;

/** A run of blocks louder than what is around them. */
export interface Burst {
  /** The first block of the run (10 ms blocks from the start of what was kept). */
  readonly block: number;
  readonly blocks: number;
  /** The loudest RMS in the run. */
  readonly rms: number;
  /** The median RMS of the surrounding 2 s at the run's loudest block. */
  readonly median: number;
  /** The run's loudest block over its median, dB. */
  readonly excessDb: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The blocks more than {@link BURST_DB} above the median of the blocks within 1 s of them, joined into runs. */
export function findBursts(rms: readonly number[]): Burst[] {
  const bursts: Burst[] = [];
  const ratio = 10 ** (BURST_DB / 20);
  let open: { block: number; blocks: number; rms: number; median: number } | null = null;
  const close = (): void => {
    if (open === null) return;
    bursts.push({ ...open, excessDb: 20 * Math.log10(open.rms / open.median) });
    open = null;
  };
  for (let k = 0; k < rms.length; k++) {
    const around = rms
      .slice(Math.max(0, k - AROUND_BLOCKS), k)
      .concat(rms.slice(k + 1, k + 1 + AROUND_BLOCKS));
    const middle = Math.max(median(around), MEDIAN_FLOOR);
    if (rms[k]! > middle * ratio) {
      if (open === null) open = { block: k, blocks: 1, rms: rms[k]!, median: middle };
      else {
        open.blocks++;
        if (rms[k]! > open.rms) {
          open.rms = rms[k]!;
          open.median = middle;
        }
      }
    } else close();
  }
  close();
  return bursts;
}

/** What one tap kept, as the summary needs it. */
export interface TapLevels {
  readonly name: string;
  readonly sampleRate: number;
  /** The audio context's time of the first block, s. */
  readonly startTime: number;
  /** How many holes the stream had (blocks that did not follow each other). */
  readonly gaps: number;
  readonly rms: readonly number[];
  readonly peak: readonly number[];
}

const dB = (value: number): string =>
  value > 0 ? `${(20 * Math.log10(value)).toFixed(1)} dBFS` : '-inf dBFS';

/** The text of `summary.txt`: per tap, its bursts. */
export function summaryText(taps: readonly TapLevels[]): string {
  const lines = [
    `Blocks of 10 ms more than ${BURST_DB} dB above the median RMS of the surrounding 2 s, per tap.`,
    "Times are audio context times (s) of the tap's own context; events.json has both clocks.",
    '',
  ];
  for (const tap of taps) {
    const seconds = tap.rms.length / 100;
    const loudest = tap.peak.reduce((top, value) => Math.max(top, value), 0);
    const bursts = findBursts(tap.rms);
    lines.push(
      `${tap.name}: ${seconds.toFixed(2)} s at ${tap.sampleRate} Hz, starting at context time ${tap.startTime.toFixed(3)} s, peak ${dB(loudest)}, ${bursts.length} burst(s), ${tap.gaps} gap(s)`,
    );
    for (const burst of bursts) {
      lines.push(
        `  at ${(tap.startTime + burst.block / 100).toFixed(2)} s, ${burst.blocks * 10} ms: RMS ${dB(burst.rms)}, median ${dB(burst.median)}, +${burst.excessDb.toFixed(1)} dB`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}
