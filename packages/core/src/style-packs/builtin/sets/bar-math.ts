/** The expressions a chart of bars is drawn by: shared by the strain graphs that cut the strain into bars. */

import { FIT_WIDTH } from './fit.ts';
import { SET_BOXES } from './geometry.ts';
import type { StrainBars } from './strain-token-types.ts';

/** The graph's height in the pack's own pixels (see `fit.ts`). */
export const HEIGHT = SET_BOXES.strainGraph.height;

/**
 * The expressions the bars of a chart are drawn by: where the chart is and how wide a bar is, how
 * high, where its reading part ends, and whether it is played.
 */
export function barMath(bars: Pick<StrainBars, 'inset' | 'gap'>): {
  readonly width: string;
  readonly left: string;
  readonly barWidth: string;
  readonly top: string;
  readonly readingBottom: string;
  readonly bottom: string;
  readonly played: string;
  readonly position: string;
} {
  const { inset, gap } = bars;
  const position = '(strains.position ?? 0)';
  const width = `${FIT_WIDTH} - ${2 * inset.x}`;
  // Every edge of a bar is on a whole unit of the chart, as the columns of a card's chart are
  // (`cards/parts/curve.ts`), so that a chart drawn at its own size has no bar that half covers a
  // pixel. Each bar starts at a whole unit of its slot, and the slots share out a whole number of
  // units, so that the last bar ends inside the chart. While a slot holds a bar two units wide and
  // its gap, the bars are all as wide (a whole number of units) and the gaps take what is left
  // over. With more bars than that, there are no gaps: each bar fills its slot up to the next
  // one's start, so that the bars touch and read as one solid outline in their own colour, not
  // as stripes. A box is never laid out narrower than the natural one (`fit.ts`), so even the most
  // bars have a slot of more than a unit.
  const left = `${inset.x} + round(index * var(--slot))`;
  const barWidth = `var(--slot) < ${gap + 2} ? round((index + 1) * var(--slot)) - round(index * var(--slot)) : floor(var(--slot)) - ${gap}`;
  const chart = `(${HEIGHT} - var(--top) - ${2 * inset.y})`;
  const bottom = `${HEIGHT} - ${inset.y}`;
  // A bar is at least one unit high, and so is a reading segment.
  const top = `min(${bottom} - 1, round(${bottom} - item.total * ${chart}))`;
  const readingBottom = `min(${bottom}, max(${top} + 1, round(${top} + item.readingPart * ${chart})))`;
  const played = `(not var(--dim) or (index + 0.5) / count <= ${position})`;
  return { width, left, barWidth, top, readingBottom, bottom, played, position };
}
