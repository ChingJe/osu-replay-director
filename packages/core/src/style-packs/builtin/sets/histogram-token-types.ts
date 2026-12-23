import type { PlateInk } from './token-types.ts';

export interface HistogramTokens {
  readonly shape: HistogramShape;
}

export type HistogramShape =
  | HistogramPlain
  | HistogramBlocks
  | HistogramLines
  | HistogramSlabs
  | HistogramPaper
  | HistogramBracket
  | HistogramCut;

/** A line of text is given by its middle line. */
export interface HistogramTitle {
  readonly size: number;
  readonly numberSize: number;
  /** The most room the unstable rate has, px: a longer number is made smaller to stay clear of `EARLY` and `LATE`. */
  readonly numberRoom: number;
  readonly edgeY: number;
  readonly urY: number;
  readonly urLabelY: number;
  readonly gap: number;
  /** Where `EARLY` starts and where `LATE` ends. */
  readonly early: number;
  readonly late: number;
  /** A triangle `half` px either side of its middle, before `EARLY` and after `LATE`; null: none. */
  readonly arrow: {
    readonly half: number;
    readonly y: number;
    readonly early: number;
    readonly late: number;
  } | null;
  /** Whether the labels are drawn smaller, not wider, at a wide letter spacing. */
  readonly fitsSpacing?: true;
}

/** The bars side by side from `x`, `width` px in all, standing on `base`. */
export interface HistogramBars {
  readonly x: number;
  readonly width: number;
  readonly base: number;
  readonly height: number;
  readonly minHeight: number;
}

export interface HistogramMean {
  readonly width: number;
  readonly y: number;
  readonly height: number;
}

export interface HistogramCounts {
  readonly labelSize: number;
  readonly valueSize: number;
  readonly labelY: number;
  readonly valueY: number;
  readonly gap: number;
  /** The line between two cells; null: none. */
  readonly rule: Band | null;
  /**
   * The widths of the four cells from `x` and the most the names in them take, with `spare` px left
   * free at the end of a number; without it the cells are equal and the names as wide as they need.
   */
  readonly cells?: {
    readonly x: number;
    readonly widths: readonly [number, number, number, number];
    readonly rooms: readonly [number, number, number, number];
    readonly spare: number;
  };
  readonly fitsSpacing?: true;
}

export interface Band {
  readonly y: number;
  readonly height: number;
}

/** The marks at the edges of the hit windows, centred on them. */
interface Ticks extends Band {
  readonly width: number;
}

/** A triangle pointing down from `y`, `half` px either side of the mean. */
export interface MeanTip {
  readonly y: number;
  readonly half: number;
  readonly depth: number;
}

interface HistogramBase {
  readonly title: HistogramTitle;
  readonly bars: HistogramBars;
  readonly mean: HistogramMean;
  readonly counts: HistogramCounts;
}

/** Bars that fill their share of the width but for `gap` px. */
interface HistogramWide extends HistogramBase {
  readonly gap: number;
  /** How much of the top of the newest hit's bar lights up, px. */
  readonly lit: number;
}

export interface HistogramPlain extends HistogramWide {
  readonly kind: 'plain';
  readonly windows: Band;
}

export interface HistogramBlocks extends HistogramWide {
  readonly kind: 'blocks';
  readonly windows: Band;
  /** The blocks of the counts, `seam` px between two; one with nothing counted is `rest`. */
  readonly blocks: Band & { readonly seam: number; readonly rest: string };
  readonly ink: PlateInk;
}

export interface HistogramLines extends HistogramBase {
  readonly kind: 'lines';
  readonly barWidth: number;
  readonly axis: Band & { readonly alpha: number };
  readonly ticks: {
    readonly width: number;
    readonly alpha: number;
    readonly great: Band;
    readonly others: Band;
  };
}

export interface HistogramSlabs extends HistogramWide {
  readonly kind: 'slabs';
  /** The cuts through the bars, `every` px up from their base. */
  readonly cuts: { readonly count: number; readonly every: number; readonly height: number };
  readonly axis: Band & { readonly fill: string };
  readonly ticks: Ticks;
}

export interface HistogramPaper extends HistogramWide {
  readonly kind: 'paper';
  readonly windows: Band;
  readonly tip: MeanTip;
  readonly namePadding: readonly [number, number];
  readonly ink: PlateInk;
}

export interface HistogramBracket extends HistogramWide {
  readonly kind: 'bracket';
  readonly axis: Band & { readonly alpha: number };
  /** How strong the body of a bar is, and the dark under it. */
  readonly body: { readonly alpha: number; readonly backAlpha: number };
  readonly ticks: Ticks;
  readonly tip: MeanTip;
}

export interface HistogramCut extends Omit<HistogramWide, 'lit'> {
  readonly kind: 'cut';
  /** How deep the pointed top of a bar is. */
  readonly point: number;
  readonly windows: Band & { readonly tip: number };
  readonly diamond: { readonly y: number; readonly half: number; readonly stroke: number };
}
