import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';
import type { StyleNode } from '../../types.ts';
import { windowShare } from '../shared.ts';
import type { HistogramBars, HistogramCounts, HistogramMean } from './histogram-token-types.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

export const JUDGED = {
  great: 'theme.judgement.great',
  ok: 'theme.judgement.ok',
  meh: 'theme.judgement.meh',
} as const;

export type WindowColours = Readonly<Record<keyof typeof JUDGED, string>>;

/** The colour of a bar, by the window the middle of its bin is in. */
export function barColour({ great, ok, meh }: WindowColours): string {
  return `(item.result == 300 ? ${great} : (item.result == 100 ? ${ok} : ${meh}))`;
}

export interface BarPlace {
  readonly x: number;
  readonly y: string;
  readonly width: string;
  readonly height: string;
}

/** The bars, one for each bin; `draw` gives what one is made of. */
export function barRepeat(
  { x, width, base, height, minHeight, gap }: HistogramBars,
  draw: (bar: BarPlace) => StyleNode[],
): StyleNode {
  const cell = `${width} / count`;
  const high = `max(${minHeight}, item.height * ${height})`;
  const place = { x: gap / 2, y: `${base} - ${high}`, width: `${cell} - ${gap}`, height: high };
  return {
    type: 'repeat',
    id: 'bins',
    each: 'hitError.bins',
    max: STYLE_PACK_LIMITS.hitErrorBins,
    item: { type: 'group', id: 'bin', x: `${x} + index * (${cell})`, children: draw(place) },
  };
}

export const HAS_HITS = 'item.count > 0';

export const IS_LIT = `${HAS_HITS} and item.lit > 0`;

/** Bars filled in the colour of their window, the top of the newest hit's lit. */
export function filledBars(
  bars: HistogramBars,
  { fill, lit }: { readonly fill: string; readonly lit: { height: number; fill: string } },
): StyleNode {
  return barRepeat(bars, (place) => [
    { type: 'rect', id: 'bar', visible: HAS_HITS, ...place, fill },
    { type: 'rect', id: 'lit', visible: IS_LIT, ...place, ...lit, opacity: 'item.lit' },
  ]);
}

export const MEAN_SHOWN = 'var(--meanLine) and hitError.average != null';

export function meanX(bars: HistogramBars): string {
  const half = bars.width / 2;
  return `${bars.x + half} + ${half} * ${windowShare('(hitError.average ?? 0)')}`;
}

export function meanLine(bars: HistogramBars, mean: HistogramMean, fill: string): StyleNode {
  return {
    type: 'rect',
    id: 'mean',
    visible: MEAN_SHOWN,
    ...mean,
    x: `${meanX(bars)} - ${mean.width / 2}`,
    fill,
  };
}

const COUNTS = [
  { id: 'ok', text: '100', value: 'count.ok', labelEm: 2.3 },
  { id: 'meh', text: '50', value: 'count.meh', labelEm: 1.6 },
  { id: 'miss', text: 'Miss', value: 'count.miss', labelEm: 3.1 },
  { id: 'break', text: 'SB', value: 'count.sliderBreak', labelEm: 1.9 },
] as const;

export type CountColours = Readonly<Record<(typeof COUNTS)[number]['id'], string>>;

export function countColours(tokens: SetTokens): CountColours {
  const { ok, meh } = JUDGED;
  return { ok, meh, miss: 'theme.judgement.miss', break: tokens.palette.neutral };
}

/** The counts of 100s, 50s, misses and slider breaks in four cells. */
export function countRow(
  tokens: SetTokens,
  bars: HistogramBars,
  counts: HistogramCounts,
  colours: CountColours,
): StyleNode {
  const width = bars.width / COUNTS.length;
  const cells = COUNTS.map((count, index) => ({
    ...count,
    x: bars.x + index * width,
    width,
    labelRoom: Math.ceil(counts.labelSize * count.labelEm),
  }));
  const { rule } = counts;
  return {
    type: 'group',
    id: 'counts',
    visible: 'var(--counts)',
    children: [
      ...(rule === null
        ? []
        : cells.slice(1).map((cell, index): StyleNode => ({
            type: 'rect',
            id: `divider-${index + 1}`,
            ...rule,
            x: cell.x - 0.5,
            width: 1,
            fill: tokens.palette.divider,
          }))),
      ...cells.map((cell): StyleNode => ({
        type: 'group',
        id: cell.id,
        x: cell.x,
        width: cell.width,
        layout: { direction: 'row', gap: counts.gap, align: 'center' },
        children: [
          // The name keeps what it needs and the number the rest of the cell, so that a count
          // with more digits than the cell has room for shrinks the two evenly.
          setLabel(tokens, {
            id: `${cell.id}-label`,
            text: cell.text,
            y: counts.labelY,
            size: counts.labelSize,
            colour: colours[cell.id],
            maxWidth: cell.labelRoom,
            shrink: 'both',
          }),
          setText(tokens, {
            id: `${cell.id}-value`,
            text: `{${cell.value}}`,
            y: counts.valueY,
            size: counts.valueSize,
            weight: tokens.numberWeight,
            tabular: true,
            maxWidth: cell.width - counts.gap - cell.labelRoom,
            shrink: 'both',
          }),
        ],
      })),
    ],
  };
}
