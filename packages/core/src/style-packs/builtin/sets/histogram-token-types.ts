export interface HistogramTokens {
  readonly shape: HistogramShape;
}

export type HistogramShape = HistogramPlain;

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
  /** A triangle `half` px either side of its middle, before `EARLY` and after `LATE`. */
  readonly arrow: {
    readonly half: number;
    readonly y: number;
    readonly early: number;
    readonly late: number;
  };
}

/** The bars side by side from `x`, `width` px in all, standing on `base`. */
export interface HistogramBars {
  readonly x: number;
  readonly width: number;
  readonly base: number;
  readonly height: number;
  readonly minHeight: number;
  /** What a bar is narrower than its share of the width. */
  readonly gap: number;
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
  readonly rule: { readonly y: number; readonly height: number } | null;
}

interface HistogramBase {
  readonly title: HistogramTitle;
  readonly bars: HistogramBars;
  readonly mean: HistogramMean;
  readonly counts: HistogramCounts;
}

export interface HistogramPlain extends HistogramBase {
  readonly kind: 'plain';
  /** How much of the top of the newest hit's bar lights up. */
  readonly lit: number;
  readonly windows: { readonly y: number; readonly height: number };
}
