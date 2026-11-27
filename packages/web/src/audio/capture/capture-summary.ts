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
  /** The context frame of the first block (`startTime` in frames). */
  readonly startFrame: number;
  /** How many holes the stream had (blocks that did not follow each other). */
  readonly gaps: number;
  readonly rms: readonly number[];
  readonly peak: readonly number[];
  /** The gain the stream applied, wherever it changed: the context frame of the block and the gain at its end. */
  readonly gains?: readonly GainEntry[];
}

/**
 * A gain the stream applied: the context frame of a block, the gain at its end and 1 when the
 * block ended in a crossing (the new sound's gain, with the old sound still fading out at its own).
 */
export type GainEntry = readonly [frame: number, gain: number, crossing?: 1];

/** A stretch in which the applied gain was on the move. */
export interface GainRun {
  /** The context frame of its first block, and the gain it reached by the last. */
  readonly frame: number;
  readonly from: number;
  readonly to: number;
  /** Frames from the first block to the last. */
  readonly frames: number;
  /** Whether it was at a join, where the old sound keeps its own gain while it crosses out. */
  readonly crossing: boolean;
}

/**
 * The runs of changes in a list of `[frame, gain]` entries made where the gain changed (the first entry is the gain to begin with, not a change): blocks of
 * a ramp follow each other within `MAX_BLOCK_GAP` frames, and a change after a longer stretch of
 * the same gain starts another run. `from` is the gain before the run's first block.
 */
export function gainRuns(gains: readonly GainEntry[]): GainRun[] {
  const runs: GainRun[] = [];
  let open: {
    frame: number;
    from: number;
    last: number;
    lastFrame: number;
    crossing: boolean;
  } | null = null;
  let before = gains[0]?.[1] ?? 1;
  const close = (): void => {
    if (open === null) return;
    runs.push({
      frame: open.frame,
      from: open.from,
      to: open.last,
      frames: open.lastFrame - open.frame,
      crossing: open.crossing,
    });
    open = null;
  };
  for (const [frame, gain, crossing] of gains.slice(1)) {
    if (open !== null && frame - open.lastFrame > MAX_BLOCK_GAP) close();
    if (open === null) {
      open = { frame, from: before, last: gain, lastFrame: frame, crossing: crossing === 1 };
    } else {
      open.last = gain;
      open.lastFrame = frame;
      if (crossing === 1) open.crossing = true;
    }
    before = gain;
  }
  close();
  return runs;
}

/** The most frames between two blocks of one ramp (blocks are 128 frames; a hole of a few is tolerated). */
const MAX_BLOCK_GAP = 512;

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
    const runs = tap.gains === undefined ? [] : gainRuns(tap.gains);
    if (tap.gains !== undefined) {
      lines.push(
        `  applied gain: ${tap.gains[0] === undefined ? 'none recorded' : `${tap.gains[0][1].toFixed(4)} at the start`}, ${runs.length} change(s)`,
      );
    }
    for (const run of runs) {
      const change = 20 * Math.log10(run.to / run.from);
      lines.push(
        `  at ${(tap.startTime + (run.frame - tap.startFrame) / tap.sampleRate).toFixed(3)} s, ${((run.frames / tap.sampleRate) * 1000).toFixed(0)} ms: gain ${run.from.toFixed(4)} -> ${run.to.toFixed(4)} (${change >= 0 ? '+' : ''}${change.toFixed(1)} dB)${run.crossing ? ", at a join: the new sound's gain, the old sound crossed out at its own" : ''}`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}
