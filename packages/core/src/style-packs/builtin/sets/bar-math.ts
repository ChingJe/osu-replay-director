/** The expressions a chart of bars is drawn by: shared by the strain graphs that cut the strain into bars. */

import { FIT_WIDTH } from './fit.ts';
import { STRAIN_GRAPH_HEIGHT as HEIGHT } from './geometry.ts';
import type { StrainBars } from './strain-token-types.ts';

/**
 * Where the bars are, `room` left round them. With room it is in variables: written out, the
 * expressions of a bar would be longer than an expression may be.
 */
export function barsBox(
  inset: StrainBars['inset'],
  room: string | 0,
): { side: number | string; bottom: string; height: string; vars: Record<string, string> } {
  const bottom = `${HEIGHT} - ${inset.y}`;
  const height = `(${HEIGHT} - var(--top) - ${2 * inset.y})`;
  if (room === 0) return { side: inset.x, bottom, height, vars: {} };
  return {
    side: 'var(--side)',
    bottom: 'var(--foot)',
    height: 'var(--tall)',
    vars: {
      side: `${inset.x} + ${room}`,
      foot: `${bottom} - ${room}`,
      tall: `${height} - 2 * ${room}`,
    },
  };
}

/**
 * The expressions the bars of a chart are drawn by: where the chart is and how wide a bar is, how
 * high, where its reading part ends, and whether it is played.
 */
export function barMath(chart: {
  /** Where the first bar starts, from the left; the last one ends as far from the right. */
  readonly side: number | string;
  /** Where every bar ends, from the top. */
  readonly bottom: string;
  /** The height of the bar of the highest strain. */
  readonly height: string;
  readonly gap: number;
}): {
  readonly width: string;
  readonly left: string;
  readonly barWidth: string;
  readonly top: string;
  readonly readingBottom: string;
  readonly bottom: string;
  /** Whether the bar is drawn as played: every one is while the part not played is not dimmed. */
  readonly played: string;
  /** Whether the play is past the bar. */
  readonly passed: string;
  readonly position: string;
} {
  const { side, bottom, height, gap } = chart;
  const position = '(strains.position ?? 0)';
  const width = `${FIT_WIDTH} - 2 * ${side}`;
  // Every edge of a bar is on a whole unit of the chart, as the columns of a card's chart are
  // (`cards/parts/curve.ts`), so that a chart drawn at its own size has no bar that half covers a
  // pixel. Each bar starts at a whole unit of its slot, and the slots share out a whole number of
  // units, so that the last bar ends inside the chart. While a slot holds a bar two units wide and
  // its gap, the bars are all as wide (a whole number of units) and the gaps take what is left
  // over. With more bars than that, there are no gaps: each bar fills its slot up to the next
  // one's start, so that the bars touch and read as one solid outline in their own colour, not
  // as stripes. A box is never laid out narrower than the natural one (`fit.ts`), so even the most
  // bars have a slot of more than a unit.
  const left = `${side} + round(index * var(--slot))`;
  const barWidth = `var(--slot) < ${gap + 2} ? round((index + 1) * var(--slot)) - round(index * var(--slot)) : floor(var(--slot)) - ${gap}`;
  // A bar is at least one unit high, and so is a reading segment.
  const top = `min(${bottom} - 1, round(${bottom} - item.total * ${height}))`;
  const readingBottom = `min(${bottom}, max(${top} + 1, round(${top} + item.readingPart * ${height})))`;
  const passed = `(index + 0.5) / count <= ${position}`;
  const played = `(not var(--dim) or ${passed})`;
  return { width, left, barWidth, top, readingBottom, bottom, played, passed, position };
}
