import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';
import type { StyleNode } from '../../types.ts';
import { windowShare } from '../shared.ts';
import type {
  Band,
  HistogramBars,
  HistogramCounts,
  HistogramMean,
} from './histogram-token-types.ts';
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

/** What a bar is drawn from; `cell` is its share of the width. */
interface BarPlace {
  readonly cell: string;
  readonly y: string;
  readonly height: string;
}

export const barIn = (cell: string, gap: number) => ({ x: gap / 2, width: `${cell} - ${gap}` });

/** The bars, one for each bin; `draw` gives what one is made of. */
export function barRepeat(
  { x, width, base, height: tallest, minHeight }: HistogramBars,
  draw: (bar: BarPlace) => StyleNode[],
): StyleNode {
  const cell = `${width} / count`;
  const height = `max(${minHeight}, item.height * ${tallest})`;
  return {
    type: 'repeat',
    id: 'bins',
    each: 'hitError.bins',
    max: STYLE_PACK_LIMITS.hitErrorBins,
    item: {
      type: 'group',
      id: 'bin',
      x: `${x} + index * (${cell})`,
      children: draw({ cell, y: `${base} - ${height}`, height }),
    },
  };
}

export const HAS_HITS = 'item.count > 0';

export const IS_LIT = `${HAS_HITS} and item.lit > 0`;

/** Bars filled in `fill`, the top of the newest hit's lit in `light`. */
export function filledBars(
  shape: { readonly bars: HistogramBars; readonly gap: number; readonly lit: number },
  { fill, light }: { readonly fill: string; readonly light: string },
): StyleNode {
  return barRepeat(shape.bars, ({ cell, ...upright }) => {
    const place = { ...barIn(cell, shape.gap), ...upright };
    return [
      { type: 'rect', id: 'bar', visible: HAS_HITS, ...place, fill },
      {
        type: 'rect',
        id: 'lit',
        visible: IS_LIT,
        ...place,
        height: shape.lit,
        fill: light,
        opacity: 'item.lit',
      },
    ];
  });
}

const middleOf = (bars: HistogramBars): number => bars.x + bars.width / 2;

/** The three windows, the 50's under the 100's under the 300's. */
export function windowBands(
  bars: HistogramBars,
  colours: WindowColours,
  draw: (x: string | number, width: string | number) => StyleNode,
): StyleNode[] {
  const middle = middleOf(bars);
  const band = (id: string, node: StyleNode, fill: string): StyleNode => ({ ...node, id, fill });
  return [
    band('band-50', draw(bars.x, bars.width), colours.meh),
    band('band-100', draw(`${middle} - var(--w100)`, '2 * var(--w100)'), colours.ok),
    band('band-300', draw(`${middle} - var(--w300)`, '2 * var(--w300)'), colours.great),
  ];
}

export const windowRect =
  (windows: Band) =>
  (x: string | number, width: string | number): StyleNode => ({
    type: 'rect',
    ...windows,
    x,
    width,
  });

interface WindowEdge {
  readonly id: string;
  readonly at: string;
  readonly window: keyof WindowColours;
}

/** The edges of the three windows from early to late, the bars' two ends among them. */
export function windowEdges(bars: HistogramBars): WindowEdge[] {
  const middle = middleOf(bars);
  return [
    { id: 'tick-50-early', at: String(bars.x), window: 'meh' },
    { id: 'tick-100-early', at: `${middle} - var(--w100)`, window: 'ok' },
    { id: 'tick-300-early', at: `${middle} - var(--w300)`, window: 'great' },
    { id: 'tick-300-late', at: `${middle} + var(--w300)`, window: 'great' },
    { id: 'tick-100-late', at: `${middle} + var(--w100)`, window: 'ok' },
    { id: 'tick-50-late', at: String(bars.x + bars.width), window: 'meh' },
  ];
}

export const MEAN_SHOWN = 'var(--meanLine) and hitError.average != null';

export function meanX(bars: HistogramBars): string {
  const half = bars.width / 2;
  return `${middleOf(bars)} + ${half} * ${windowShare('(hitError.average ?? 0)')}`;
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

type Count = (typeof COUNTS)[number];

export type CountColours = Readonly<Record<Count['id'], string>>;

export function countColours(tokens: SetTokens): CountColours {
  const { ok, meh } = JUDGED;
  return { ok, meh, miss: 'theme.judgement.miss', break: tokens.palette.neutral };
}

type CountCell = Count & {
  readonly index: number;
  readonly x: number;
  readonly width: number;
  readonly labelRoom: number;
  readonly valueRoom: number;
};

function countCells(bars: HistogramBars, counts: HistogramCounts): CountCell[] {
  const { cells, gap, labelSize } = counts;
  let next = cells?.x ?? bars.x;
  return COUNTS.map((count, index) => {
    const x = next;
    const width = cells?.widths[index] ?? bars.width / COUNTS.length;
    next += width;
    // The name keeps what it needs and the number the rest of the cell, so that a count with more
    // digits than the cell has room for shrinks the two evenly.
    const labelRoom = cells?.rooms[index] ?? Math.ceil(labelSize * count.labelEm);
    const valueRoom = width - gap - labelRoom - (cells?.spare ?? 0);
    return { ...count, index, x, width, labelRoom, valueRoom };
  });
}

interface CountInks {
  readonly names: CountColours;
  readonly numbers?: CountColours;
}

/** The counts of 100s, 50s, misses and slider breaks in four cells. */
export function countRow(
  tokens: SetTokens,
  { bars, counts }: { readonly bars: HistogramBars; readonly counts: HistogramCounts },
  { names, numbers }: CountInks,
  more: {
    readonly behind?: (cell: CountCell) => StyleNode;
    /** Added to the name of a count. */
    readonly name?: (cell: CountCell) => Partial<StyleNode>;
  } = {},
): StyleNode {
  const cells = countCells(bars, counts);
  const { rule } = counts;
  return {
    type: 'group',
    id: 'counts',
    visible: 'var(--counts)',
    children: [
      ...(rule === null
        ? []
        : cells.slice(1).map((cell): StyleNode => ({
            type: 'rect',
            id: `divider-${cell.index}`,
            ...rule,
            x: cell.x - 0.5,
            width: 1,
            fill: tokens.palette.divider,
          }))),
      ...(more.behind === undefined ? [] : cells.map(more.behind)),
      ...cells.map((cell): StyleNode => ({
        type: 'group',
        id: cell.id,
        x: cell.x,
        width: cell.width,
        layout: { direction: 'row', gap: counts.gap, align: 'center' },
        children: [
          {
            ...setLabel(tokens, {
              id: `${cell.id}-label`,
              text: cell.text,
              y: counts.labelY,
              size: counts.labelSize,
              colour: names[cell.id],
              maxWidth: cell.labelRoom,
              shrink: 'both',
              fitsSpacing: counts.fitsSpacing === true,
            }),
            ...more.name?.(cell),
          },
          setText(tokens, {
            id: `${cell.id}-value`,
            text: `{${cell.value}}`,
            y: counts.valueY,
            size: counts.valueSize,
            weight: tokens.numberWeight,
            tabular: true,
            maxWidth: cell.valueRoom,
            shrink: 'both',
            ...(numbers === undefined ? {} : { colour: numbers[cell.id] }),
          }),
        ],
      })),
    ],
  };
}

export interface DrawnHistogram {
  readonly nodes: StyleNode[];
  readonly vars?: Readonly<Record<string, string>>;
}
