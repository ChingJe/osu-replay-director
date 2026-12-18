/** The tokens of the hit error element: its places and the shape of its bar. Part of `SetTokens`. */

import type { HitErrorPaper } from './paper-token-types.ts';

/** The bar drawn as bands: the 50 window in the colour of the 50, the 100 and the 300 over it. */
export interface HitErrorBands {
  readonly kind: 'bands';
}

/**
 * The bar drawn as one line `thickness` px thick in `line`, with a tick of `tick` at the edge of
 * each window (the 300, the 100 and the 50, on either side), as high as the bar.
 */
export interface HitErrorLine {
  readonly kind: 'line';
  readonly thickness: number;
  readonly line: string;
  readonly tick: string;
}

/**
 * The bar drawn as one line `thickness` px thick in `line`, with a tick at the edge of each window
 * in that judgement's colour, `overhang` px higher than the bar at either end. The hits are marks
 * in the palette, the mean a triangle `mean.width` by `mean.height` in `mean.colour`, `mean.lift`
 * px above the bar. In the header the unstable rate's label is `ur.labelSize` px and its number
 * `ur.valueSize`, `ur.gap` apart, the label `ur.labelDrop` px lower than the number's line, and
 * the mean error is `meanSize` px; each count is a name of `count.labelSize` px in the
 * judgement's colour and a number of `count.valueSize` px in the text colour, `count.gap` apart.
 * The panel has no dividers between the counts.
 */
export interface HitErrorBracket {
  readonly kind: 'bracket';
  readonly thickness: number;
  readonly line: string;
  readonly overhang: number;
  readonly mean: {
    readonly width: number;
    readonly height: number;
    readonly lift: number;
    readonly colour: string;
  };
  readonly ur: {
    readonly labelSize: number;
    readonly valueSize: number;
    readonly gap: number;
    readonly labelDrop: number;
  };
  readonly meanSize: number;
  readonly count: {
    readonly labelSize: number;
    readonly valueSize: number;
    readonly gap: number;
    readonly labelDrop: number;
    /** The share of the theme's letter spacing the name has (the names are short and tight). */
    readonly spacing: number;
  };
}

/**
 * The bar drawn as a base `base.height` px high in `base.colour` along the bottom of the bar and
 * a tick `width` px wide, as high as the bar, at the edge of each window (the 300, the 100 and
 * the 50, on either side), in the colours `great`, `ok` and `meh` (colour expressions).
 */
export interface HitErrorTicks {
  readonly kind: 'ticks';
  readonly width: number;
  readonly base: { readonly height: number; readonly colour: string };
  readonly great: string;
  readonly ok: string;
  readonly meh: string;
}

/**
 * The bar drawn as three nested hexagons (their ends as deep as half the bar is high): the 50
 * window in the colour of the 50, the 100 and the 300 over it. The mean is a diamond `mean` px
 * wide in the palette's colour, `mean * 1.2` px high.
 */
export interface HitErrorHex {
  readonly kind: 'hex';
  readonly mean: number;
}

/** The places in the hit error module, in px of its box (the bar is the module's centre). */
export interface HitErrorTokens {
  /** The padding of the panel, and the middle lines of its header and of the count row. */
  readonly padding: number;
  readonly headerY: number;
  readonly countY: number;
  /** The bar's top and height with the panel on. */
  readonly panelBar: { readonly y: number; readonly height: number };
  /** The bar's top and height with the panel off, and the middle line of the unstable rate above it. */
  readonly freeBar: { readonly y: number; readonly height: number; readonly unstableRateY: number };
  /** What colour the number of a count is: its judgement's, or the text colour. */
  readonly countInk: 'judgement' | 'text';
  /**
   * The most of the ink (0–1) that is mixed into the colour of a count's label, so that the
   * labels, which are the only judgement colours a set with an ink writes, stay readable when
   * the ink is set dark for a light background: the share is this much for a black ink and falls
   * to 0 as the ink's luminance rises to 0.5, so a light ink leaves the judgement colours as
   * they are. 0 keeps the judgement colours with any ink. Only a set with an ink can mix them.
   */
  readonly labelInk: number;
  /** How the bar shows the hit windows. */
  readonly bar:
    HitErrorBands | HitErrorLine | HitErrorTicks | HitErrorPaper | HitErrorBracket | HitErrorHex;
}
