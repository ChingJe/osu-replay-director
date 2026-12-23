/**
 * The tokens of a set's optional styles: other ways to draw an element than the set's own, listed
 * after it in the style menu (`combo.arc-track` after `combo.arc`). A set has the optional styles
 * whose tokens it gives; each has a `shape` of a `kind`, as the set's own elements do, so that
 * another set can draw the same style its own way. Part of `SetTokens` (`token-types.ts`). Places
 * are in px of the element's box in the 1920 by 1080 reference frame.
 */

import type { BreakBurst } from './counter-token-types.ts';
import type { ChaseTokens } from './chase-token-types.ts';
import type { PaperInk } from './paper-token-types.ts';
import type { PlayerRing } from './player-token-types.ts';
import type { PlateInk } from './token-types.ts';
import type { SwitchedEdge } from '../switched-edge.ts';

/** The optional styles a set has, by the part of their ids after the set's (`track` of `combo.arc-track`). */
export interface SetVariants {
  readonly comboTrack?: ComboTrackTokens;
  readonly chase?: ChaseTokens;
  readonly badge?: BadgeTokens;
  readonly histogram?: HistogramTokens;
  readonly vertical?: VerticalTokens;
}

/** The styles for vertical videos: the song, the player, the combo, the pp and the place on the leaderboard. */
export interface VerticalTokens {
  readonly shape:
    | VerticalPlain
    | VerticalBlocks
    | VerticalLines
    | VerticalSlabs
    | VerticalPaper
    | VerticalBracket
    | VerticalCut;
  /** The edge of the elements that have no plate, as `edges` of the set. */
  readonly edges?: { readonly mapInfo: SwitchedEdge; readonly playerInfo: SwitchedEdge };
}

/** Leaning plates with a rule along the top, the mods on plates of their own. */
export interface VerticalPlain {
  readonly kind: 'plain';
  readonly lean: number;
  readonly rule: number;
  readonly pictureRadius: number;
  readonly modRadius: number;
}

export interface VerticalBlocks {
  readonly kind: 'blocks';
  /** The ink on a block in the accent or in the text colour. */
  readonly ink: PlateInk;
}

export interface VerticalLines {
  readonly kind: 'lines';
  /** The edge round the letters and the lines, px, and its colour. */
  readonly edge: number;
  readonly edgeColour: string;
}

export interface VerticalSlabs {
  readonly kind: 'slabs';
  /** How far down and right the hard shadow of a slab is, px. */
  readonly drop: number;
  readonly textShadow: { readonly x: number; readonly y: number };
  /** The ink on a slab in the accent or in the text colour. */
  readonly ink: PlateInk;
  readonly ring: PlayerRing;
  readonly burst: BreakBurst;
}

/** Plates of paper, the second ink `off` px beside each. */
export interface VerticalPaper extends PaperInk {
  readonly kind: 'paper';
  readonly off: number;
}

/** Corner brackets and no plates, texts and marks in an edge of the colour `edge`. */
export interface VerticalBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  readonly stroke: number;
  readonly edge: string;
}

/** Plates with cut corners, those of the counters cut by `counterCut`. */
export interface VerticalCut {
  readonly kind: 'cut';
  readonly cut: number;
  readonly counterCut: number;
}

/** The combo over a track as long as the beatmap's full combo, with a notch at the highest combo. */
export interface ComboTrackTokens {
  readonly shape: ComboTrackPlain;
}

/** The combo track on the set's backing, its number above the track. */
export interface ComboTrackPlain {
  readonly kind: 'plain';
  /** Where the number starts and the middle line it stands on; the mark after it is `markSize` px. */
  readonly number: { readonly x: number; readonly y: number; readonly markSize: number };
  /** The track, the whole beatmap's combo. */
  readonly track: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** The cap at the track's right end. */
  readonly cap: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** The notch at the highest combo: a triangle pointing up, `half` px either side of its middle, centred on `y`. */
  readonly notch: { readonly half: number; readonly y: number };
  /** The `FC` tag, right-aligned at the track's right end, on the middle line `y`, `size` px high. */
  readonly fc: { readonly y: number; readonly size: number };
  /** How long the fill and the notch take to glide to a new combo, ms. */
  readonly glide: number;
}

/** The star rating on a plate in the colour of the difficulty. */
export interface BadgeTokens {
  readonly shape: BadgePlain;
}

/** The badge as a leaning plate with a star and the rating on it. */
export interface BadgePlain {
  readonly kind: 'plain';
  /** How far the plate's sides lean, px. */
  readonly lean: number;
  /** The star: its middle across, and the radius of its points and of its inner corners. */
  readonly star: { readonly x: number; readonly radius: number; readonly inner: number };
  /** Where the rating starts. */
  readonly numberX: number;
  /** The ink on the plate, whose colour is the difficulty's or the accent. */
  readonly ink: PlateInk;
}

/** The hit error as the distribution of the hits so far across the 50 window, with the counts under it. */
export interface HistogramTokens {
  readonly shape: HistogramPlain;
}

/**
 * The histogram on the set's backing: a title row, the bars, the hit windows under them, a line
 * at the mean error and a row of counts. The text lines are given as the middle line of the text
 * (the line `valign: middle` puts the middle of the font's box on).
 */
export interface HistogramPlain {
  readonly kind: 'plain';
  /**
   * The title row, which nothing below it may reach up into: `EARLY` and `LATE` at the ends with
   * an arrow each (a triangle `arrow.half` px either side of its middle, `arrow.y` down the box,
   * `arrow.inset` px from the bars' end), and the unstable rate centred, its number
   * `numberSize` px high with `gap` px between it and its label.
   */
  readonly title: {
    readonly size: number;
    readonly numberSize: number;
    /** The most room the unstable rate has, px: a longer number is made smaller to fit, so that it stays clear of `EARLY` and `LATE`. */
    readonly numberRoom: number;
    readonly edgeY: number;
    readonly urY: number;
    readonly urLabelY: number;
    readonly gap: number;
    readonly arrow: { readonly half: number; readonly y: number; readonly inset: number };
    readonly textInset: number;
  };
  /**
   * The bars: `count` of them side by side from `x`, `width` px in all, each cell `gap` px
   * narrower than its share, standing on `base` and up to `height` px high (never under
   * `minHeight`), and the 2 px of the newest hit's bar that light up (`lit`).
   */
  readonly bars: {
    readonly x: number;
    readonly width: number;
    readonly gap: number;
    readonly base: number;
    readonly height: number;
    readonly minHeight: number;
    readonly lit: number;
  };
  /** The hit windows as bands under the bars, and the mean error's line (`y` to `y + height`). */
  readonly windows: { readonly y: number; readonly height: number };
  readonly mean: { readonly width: number; readonly y: number; readonly height: number };
  /**
   * The counts: four cells over the bars' width, each a name of `labelSize` px and a number of
   * `valueSize` px `gap` px from it, on their middle lines `labelY` and `valueY`; a line `rule`
   * high from `ruleY` between two cells.
   */
  readonly counts: {
    readonly labelSize: number;
    readonly valueSize: number;
    readonly labelY: number;
    readonly valueY: number;
    readonly gap: number;
    readonly ruleY: number;
    readonly rule: number;
  };
}
