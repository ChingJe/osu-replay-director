/** The tokens of the health element: its colours and the shape of its bars. Part of `SetTokens`. */

import type { PaperInk } from './paper-token-types.ts';

/** The health element: its bars' default colours, and how they are drawn (`shape`). */
export interface HealthTokens {
  /** The colour of the bar: a role of the theme (the option's default), or the set's ink. */
  readonly fill: 'accent' | 'text' | 'ink';
  /** The colour below the threshold, and the threshold in per cent. */
  readonly danger: string;
  readonly dangerAt: number;
  /** How strong the track shows, 0–1: it is the track option's colour at that opacity. */
  readonly trackAlpha: number;
  readonly shape:
    HealthCurve | HealthFrame | HealthPaperFrame | HealthChips | HealthScale | HealthHex;
}

/** Two lines along a curve with round ends, as thick as the option says. */
export interface HealthCurve {
  readonly kind: 'curve';
  /** The default thickness of the bar, in px. */
  readonly thickness: number;
  /**
   * The left bar's centre line, in px of the box, from its outer end to the gap in the middle:
   * the outer end, a cubic curve (its four points, cut into `segments`) and the inner end. The
   * right bar is its mirror image.
   */
  readonly line: {
    readonly outer: [number, number];
    readonly step: readonly [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ];
    readonly segments: number;
    readonly inner: [number, number];
  };
}

/** Two straight bars in frames (the track), with the gap in the middle an option. */
export interface HealthFrame {
  readonly kind: 'frame';
  /**
   * The frames' top and height, the distance of the outer end from the box's edge, and the fill's
   * inset from its frame along and across the bar (negative: the fill is larger than the frame).
   */
  readonly y: number;
  readonly height: number;
  readonly edge: number;
  readonly inset: { readonly x: number; readonly y: number };
  /** The default gap in the middle. */
  readonly gap: number;
}

/** The frames of `HealthFrame` on paper: the second ink stands `off` px beside each frame, which is that much narrower. */
export interface HealthPaperFrame extends Omit<HealthFrame, 'kind'>, PaperInk {
  readonly kind: 'paperFrame';
  readonly off: number;
}

/**
 * Two rows of small slanted chips, one either side of the gap in the middle: the health lights
 * the chips from the inner end outwards, so the outer ones go dark first. A chip is `height` high
 * from `y`, its top edge leans `lean` px, the chips overlap by `overlap` px, the outermost is
 * `edge` px from the box's edge, and `count` is the default number of chips on a side.
 */
export interface HealthChips {
  readonly kind: 'chips';
  readonly count: number;
  readonly y: number;
  readonly height: number;
  readonly lean: number;
  readonly overlap: number;
  readonly edge: number;
  /** The default gap in the middle. */
  readonly gap: number;
}

/**
 * A scale each side of the gap in the middle: a thin track, `ticks` + 1 ticks along it (a long
 * one every `every`, `major` px high, the others `minor`, all standing on the line `tickBase`) and
 * the health as a band `band.height` high from `band.y` with a dark edge (`edgeInk`, `edge` px)
 * round it; the ticks under the band are in the bar's colour, the others in `restInk`.
 */
export interface HealthScale {
  readonly kind: 'scale';
  readonly ticks: number;
  readonly every: number;
  readonly major: number;
  readonly minor: number;
  readonly tickBase: number;
  readonly track: { readonly y: number; readonly height: number };
  readonly band: { readonly y: number; readonly height: number };
  readonly edge: number;
  readonly edgeInk: string;
  readonly restInk: string;
  /** The default gap in the middle. */
  readonly gap: number;
}

/**
 * Two pointed bars (hexagons, `height` high from `y`, their ends `tip` px deep) either side of the
 * gap in the middle; the fill shortens from the outer end, and through it runs a light line
 * (`core`: `height` high from `y`, kept `inset` px from the fill's ends, in `ink` at `alpha`).
 */
export interface HealthHex {
  readonly kind: 'hex';
  readonly y: number;
  readonly height: number;
  readonly tip: number;
  readonly core: {
    readonly y: number;
    readonly height: number;
    readonly inset: number;
    readonly ink: string;
    readonly alpha: number;
  };
  /** The default gap in the middle. */
  readonly gap: number;
}
