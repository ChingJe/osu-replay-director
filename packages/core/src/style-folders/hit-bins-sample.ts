/**
 * Made-up `hitError.bins` for the states a style is drawn in: the 21 bins of a play whose hit
 * windows are the sample play's (`hitWindow.*` of the middle of a play), with the counts a state
 * gives them. The value's own definition is `hitBinsAt` (`hud/hit-bins.ts`); these only give
 * a style something of the same shape to draw.
 */
import { HIT_ERROR_BINS } from '../hud/hit-bins.ts';
import type { Item } from '../style-packs/run/values.ts';

/** The sample play's hit windows (`hitWindow.great`, `.ok`, `.meh`), ms. */
const WINDOWS = { great: 40, ok: 80, meh: 120 } as const;

const BINS = HIT_ERROR_BINS;

/** The bin that `lit` of 0 to 1 is on, in the bins `sampleBins` gives. */
export interface SampleLit {
  readonly bin: number;
  readonly amount: number;
}

/**
 * The bins of the sample play with `counts` hits in them (21 numbers, early to late), the bin
 * of `lit` fresh. A count is as high as the highest or 4, whichever is more, like the real value.
 */
export function sampleBins(counts: readonly number[], lit?: SampleLit): Item[] {
  const peak = Math.max(4, ...counts);
  const width = (2 * WINDOWS.meh) / BINS;
  return Array.from({ length: BINS }, (_, bin) => {
    const middle = -WINDOWS.meh + (bin + 0.5) * width;
    const distance = Math.abs(middle);
    return {
      offset: middle,
      count: counts[bin] ?? 0,
      height: (counts[bin] ?? 0) / peak,
      result: distance < WINDOWS.great ? 300 : distance < WINDOWS.ok ? 100 : 50,
      lit: lit?.bin === bin ? lit.amount : 0,
    };
  });
}

/** A play with no hits yet: every bin there and empty. */
export function emptyBins(): Item[] {
  return sampleBins(new Array<number>(BINS).fill(0));
}

/** A play in the middle: a mound of hits peaking at bin 10 (the middle), the bin 12 fresh. */
export function moundBins(): Item[] {
  const counts = [0, 0, 1, 1, 2, 4, 7, 12, 19, 27, 31, 26, 18, 11, 6, 3, 2, 1, 0, 0, 0];
  return sampleBins(counts, { bin: 12, amount: 0.5 });
}

/** The highest every bin can be: all of them as high as the highest, the one in the middle fresh. */
export function fullBins(): Item[] {
  return sampleBins(new Array<number>(BINS).fill(99_999), { bin: 10, amount: 1 });
}
