/**
 * The tokens of a set's optional styles: other ways to draw an element than the set's own, listed
 * after it in the style menu (`combo.arc-track` after `combo.arc`). A set has the optional styles
 * whose tokens it gives; each has a `shape` of a `kind`, as the set's own elements do, so that
 * another set can draw the same style its own way. Part of `SetTokens` (`token-types.ts`). Places
 * are in px of the element's box in the 1920 by 1080 reference frame.
 */

import type { PlateInk } from './token-types.ts';

/** The optional styles a set has, by the part of their ids after the set's (`track` of `combo.arc-track`). */
export interface SetVariants {
  readonly comboTrack?: ComboTrackTokens;
  readonly chase?: ChaseTokens;
  readonly badge?: BadgeTokens;
  readonly histogram?: HistogramTokens;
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

/** The set's leaderboard with two chips at the play's row: how far the row above is, and the row below. */
export interface ChaseTokens {
  readonly shape: ChasePlain;
}

/**
 * The chips as rectangles at the right edge of the box, each across the edge between the play's
 * row and its neighbour's. Sizes are as the chips are drawn in the box of the built-in layout
 * preset (the leaderboard's is taller than its natural box, see `geometry.ts`).
 */
export interface ChasePlain {
  readonly kind: 'plain';
  /** A chip's height and the radius of its corners. */
  readonly height: number;
  readonly radius: number;
  /**
   * How far above the edge between the two rows a chip's middle is: the middle of the room
   * between the ink of the two rows' texts, which is not quite at the edge.
   */
  readonly lift: number;
  /** The gap's size, px, and its weight when it is far and when it is near. */
  readonly size: number;
  readonly weight: number;
  readonly nearWeight: number;
  /**
   * The chip's size follows the rows' as they shrink (many rows in the box), but its text is
   * never drawn below `minSize` px, and its plate is never lower than `minHeight` px: where the
   * rows leave less room than that between the ink of their texts and `clearance` px either side
   * of the plate, the chips are not drawn.
   */
  readonly minSize: number;
  readonly minHeight: number;
  readonly clearance: number;
  /**
   * How high the ink of one row's texts is, from the top of the first to the bottom of the last,
   * px of a row at its full size: what the rows leave of their height between one row's ink and
   * the next's is the room a chip has.
   */
  readonly inkSpan: number;
  /** The room either side of the text that a chip is wider by; the text ends `right` px before the chip's right edge. */
  readonly padding: number;
  readonly right: number;
  /** The arrow: a triangle `half` px either side of its middle, whose middle is `x` px from the chip's left edge. */
  readonly arrow: { readonly half: number; readonly x: number };
  /** The unit written after a gap in pp (a score's gap has none). */
  readonly ppUnit: string;
  /** The ink on a chip in the accent or the text colour. */
  readonly ink: PlateInk;
  /**
   * How far from a whole row apart the play's row and a neighbour may be with the chip still
   * shown, in rows: the chip fades out over that much, so it never stands over a row that moves.
   */
  readonly fade: number;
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
