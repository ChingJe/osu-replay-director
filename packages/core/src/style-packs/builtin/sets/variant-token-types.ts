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
