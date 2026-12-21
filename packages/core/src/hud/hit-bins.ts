/**
 * The distribution of a play's hit errors in 21 bins across the 50 window, worked out once for
 * the whole play (`recordHitBins`) and read at a time (`hitBinsAt`): how many hits each bin has
 * so far, how high it stands against the highest, and how freshly the newest hit landed in it.
 * It counts the same hits as the unstable rate (`PlayRecord.hits`) in the unit the unstable rate
 * uses, so a bin's place does not depend on which client recorded the play.
 */

import { partitionPoint } from '../math.ts';
import type { TimingResult } from '../game/types.ts';
import type { HitRecord, PlayRecord } from './play-record.ts';

/** How many bins the distribution has. */
export const HIT_ERROR_BINS = 21;

/** How long the bin of the newest hit takes to fade from fresh to plain, in real ms. */
const HIT_BIN_FRESH_MS = 350;

/**
 * The least the highest bin counts as having, so that the first few hits of a play do not each
 * fill a whole bar.
 */
const HIT_BIN_MIN_PEAK = 4;

/** The windows of the hit error, one-sided, in beatmap ms. */
export interface HitBinWindows {
  readonly hit300: number;
  readonly hit100: number;
  readonly hit50: number;
}

/** What a bin is, whatever the time: where it is and which window its middle is in. */
export interface HitBinPlace {
  /** The middle of the bin, in the unit of the unstable rate; negative is early. */
  readonly offset: number;
  /** The window the middle of the bin is in. */
  readonly result: TimingResult;
}

/** The bins of a play and the hits in each, for looking up a time. */
export interface HitBinRecord {
  readonly places: readonly HitBinPlace[];
  /** The bin of each of the play's hits, in the order of `PlayRecord.hits`. */
  readonly binOf: Uint8Array;
  /** For each bin the places in `PlayRecord.hits` of the hits that fell in it, in order. */
  readonly hitsOf: readonly Uint32Array[];
}

/** One bin at a time: what a style reads of it (`hitError.bins`). */
export interface HitBin extends HitBinPlace {
  /** The hits in the bin so far. */
  readonly count: number;
  /** `count` over the highest count (at least `HIT_BIN_MIN_PEAK`), 0 to 1. */
  readonly height: number;
  /** 1 for the bin the newest hit fell in as it lands, falling to 0 over `HIT_BIN_FRESH_MS`; 0 for the others. */
  readonly lit: number;
}

/**
 * The bins of `hits`: `HIT_ERROR_BINS` of equal width from minus to plus the 50 window of
 * `windows` (a hit at the edge falls in the outermost bin). `rate` divides the errors as it
 * does for the unstable rate (`PlayRecord.unstableRates`): a bin's middle is a beatmap offset
 * over `rate`, while which bin a hit falls in is decided in beatmap ms.
 */
export function recordHitBins(
  hits: readonly HitRecord[],
  windows: HitBinWindows,
  rate: number,
): HitBinRecord {
  const reach = windows.hit50;
  const width = (2 * reach) / HIT_ERROR_BINS;
  const places: HitBinPlace[] = [];
  for (let bin = 0; bin < HIT_ERROR_BINS; bin++) {
    const middle = -reach + (bin + 0.5) * width;
    const distance = Math.abs(middle);
    places.push({
      offset: middle / rate,
      result: distance < windows.hit300 ? 300 : distance < windows.hit100 ? 100 : 50,
    });
  }
  const binOf = new Uint8Array(hits.length);
  const sizes = new Array<number>(HIT_ERROR_BINS).fill(0);
  hits.forEach((hit, index) => {
    const bin = Math.min(HIT_ERROR_BINS - 1, Math.max(0, Math.floor((hit.offset + reach) / width)));
    binOf[index] = bin;
    sizes[bin]!++;
  });
  const hitsOf = sizes.map((size) => new Uint32Array(size));
  const filled = new Array<number>(HIT_ERROR_BINS).fill(0);
  binOf.forEach((bin, index) => {
    hitsOf[bin]![filled[bin]!++] = index;
  });
  return { places, binOf, hitsOf };
}

/** The bins of the play at beatmap time `time`: the hits up to and including it are counted. */
export function hitBinsAt(record: PlayRecord, time: number): HitBin[] {
  const { hits, hitBins } = record;
  const hitCount = partitionPoint(hits.length, (index) => hits[index]!.time <= time);
  const counts = hitBins.hitsOf.map((members) =>
    partitionPoint(members.length, (index) => members[index]! < hitCount),
  );
  const peak = Math.max(HIT_BIN_MIN_PEAK, ...counts);
  const rate = record.clockRate > 0 ? record.clockRate : 1;
  const newest = hitCount === 0 ? null : hits[hitCount - 1]!;
  const freshBin = hitCount === 0 ? -1 : hitBins.binOf[hitCount - 1]!;
  const fresh =
    newest === null
      ? 0
      : Math.min(1, Math.max(0, 1 - (time - newest.time) / rate / HIT_BIN_FRESH_MS));
  return hitBins.places.map((place, bin) => ({
    ...place,
    count: counts[bin]!,
    height: counts[bin]! / peak,
    lit: bin === freshBin ? fresh : 0,
  }));
}
