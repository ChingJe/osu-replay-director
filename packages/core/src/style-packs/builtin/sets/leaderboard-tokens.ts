/**
 * The tokens of a set's leaderboard: where a row puts its parts, in each way a set draws one
 * (`shape` of a `kind`). Part of `SetTokens` (`token-types.ts`).
 */

import type { LeaderboardPaper } from './paper-token-types.ts';
import type { PlateInk } from './token-types.ts';

/**
 * The places in a leaderboard row as drawn at full size, in px. Right-hand columns are counted
 * from the content's right edge, so that a row that is shrunk to fit many rows still fills the
 * width.
 */
export interface LeaderboardTokens {
  /**
   * A row's height, the width of its content in the natural box and where it starts (the row's
   * left edge is 0): what the box has right of the content is the margin the content keeps in a
   * box of any width.
   */
  readonly row: { readonly height: number; readonly width: number; readonly left: number };
  /** The footer's height. */
  readonly footer: number;
  /** How strongly the rows of the other players show by default (the `Other rows` option), per cent. */
  readonly otherRows: number;
  /** The middle lines of a row's two text lines. */
  readonly upper: number;
  readonly lower: number;
  readonly shape:
    | LeaderboardPlain
    | LeaderboardBlocks
    | LeaderboardCut
    | LeaderboardLines
    | LeaderboardSlabs
    | LeaderboardPaper
    | LeaderboardBracket;
}

/** What the rows that have a profile picture (and a grade, and a tag for the mods) place. */
interface LeaderboardPictured {
  /**
   * The row's picture: its place, side and corner radius, and how far above its middle the
   * initial of a stand-in is drawn (to stay clear of a grade drawn on the picture's corner).
   */
  readonly avatar: {
    readonly x: number;
    readonly side: number;
    readonly radius: number;
    readonly initialLift: number;
  };
  /** Where the name and the score start with and without a picture. */
  readonly nameX: { readonly withAvatar: number; readonly without: number };
  /** How far the right-hand columns' right edges are from the content's right edge. */
  readonly fromRight: {
    readonly pp: number;
    readonly miss: number;
    readonly combo: number;
    readonly mods: number;
  };
  /** How much farther left the combo ends beside three digits of misses, and beside four. */
  readonly comboGives: { readonly hundreds: number; readonly thousands: number };
  /** The mods tag's size, and the room kept free at each side of its writing. */
  readonly mods: { readonly width: number; readonly height: number; readonly padding: number };
  /**
   * The rank: its centre's x, its size, its middle line with and without a picture, and how wide
   * it may be (`maxWidth`: ranks of one and two digits never fill it) and how wide a rank of
   * three digits is squeezed to (`tightWidth`, which leaves a gap before what stands after it).
   */
  readonly rank: {
    readonly x: number;
    readonly size: number;
    readonly withAvatarY: number;
    readonly withoutY: number;
    readonly maxWidth: number;
    readonly tightWidth: number;
  };
  /**
   * The grade's place with a picture (its right edge's x, on the picture's corner) and without
   * (its centre's x, under the rank, and the width it is squeezed to).
   */
  readonly grade: {
    readonly withAvatar: { readonly x: number; readonly y: number };
    readonly without: { readonly x: number; readonly y: number; readonly maxWidth: number };
  };
  /** Whether the footer's words are slanted. */
  readonly footerItalic: boolean;
}

/**
 * Plain rows: the play's row has a bar (`mark` wide, `markHeight` high) to the left of its
 * content. The space between the pp column and the mods column is an option (`Mods gap`): the
 * distances in `fromRight` are those at `modsGap`, the option's default, and the pp, the
 * accuracy, the combo and the misses move right or left of them by the difference.
 */
export interface LeaderboardPlain extends LeaderboardPictured {
  readonly kind: 'plain';
  readonly mark: number;
  readonly markHeight: number;
  readonly modsGap: number;
}

/**
 * Rows of text on nothing, with no picture and no grade: the rank in the display face at `rank`
 * (its centre's x and size), the name and the score line from `nameX`, the pp and the accuracy
 * ending `fromRight.pp` from the content's right edge and the mods ending `fromRight.mods`. The
 * play's row is written in the accent, with a short dash (`dash`, from `x` on the row's middle
 * line) before it. The footer starts at `footerX`.
 */
export interface LeaderboardLines {
  readonly kind: 'lines';
  /**
   * The rank's centre x and size, how wide it may be (ranks of one and two digits never fill it)
   * and how wide a rank of three digits is squeezed to (it leaves a gap before the name).
   */
  readonly rank: {
    readonly x: number;
    readonly size: number;
    readonly maxWidth: number;
    readonly tightWidth: number;
  };
  readonly nameX: number;
  readonly nameSize: number;
  readonly nameWeight: number;
  readonly ppSize: number;
  readonly fromRight: { readonly pp: number; readonly mods: number };
  /** The room of the score line from `nameX`: the score, the combo and the misses share it, and the accuracy has the rest. */
  readonly detailsWidth: number;
  readonly dash: { readonly x: number; readonly width: number; readonly height: number };
  readonly footerX: number;
  readonly footerSize: number;
}

/**
 * Rows on a thin rule each, with no plate: the rank (two digits, centred on `rank.x`), the name
 * (starting at `nameX`) with the score, combo and misses under it, the pp at the right with its
 * unit at `ppRight` from the content's right edge and the accuracy under it, the mods in a column
 * `modsColumn` wide at the right end. The play being shown stands in brackets (`arm` px long, a
 * margin of `frameMargin` px round the content) and in the accent; the other rows are dimmed.
 * The footer's middle line is `footerY` below the list, `footerSize` px high. The break's dots
 * stand in the column of the ranks.
 */
export interface LeaderboardBracket {
  readonly kind: 'bracket';
  readonly rank: { readonly x: number; readonly size: number; readonly maxWidth: number };
  readonly nameX: number;
  readonly nameSize: number;
  readonly nameWeight: number;
  readonly detailsSize: number;
  readonly detailsGap: number;
  /** The room of the score, the combo and the misses, each, and what the details leave to the pp's column (right of the details). */
  readonly detailsRoom: { readonly score: number; readonly combo: number; readonly misses: number };
  readonly ppSize: number;
  readonly ppUnitSize: number;
  /** The pp's right edge and the room of its number, and the room the accuracy has. */
  readonly ppRight: number;
  readonly ppUnitGap: number;
  readonly ppRoom: number;
  readonly accuracyRoom: number;
  /** What the details leave free at the right of the row. */
  readonly detailsFree: number;
  /** What the name of the play's row leaves free there. */
  readonly nameFree: number;
  readonly modsColumn: number;
  /**
   * The mods written as text when no skin has icons for them: their size, the room they have and
   * the least they are squeezed to (a share of their width) before they end with an ellipsis.
   */
  readonly modsText: { readonly size: number; readonly room: number; readonly least: number };
  /** The badge of a mod a skin has no icon for: its plate's colour and its letters'. */
  readonly modBadge: {
    readonly fill: string;
    readonly size: number;
    readonly weight: number;
    readonly ink: string;
  };
  /** How far the unit of the pp stands below the number's middle line. */
  readonly ppUnitDrop: number;
  readonly arm: number;
  /** How thick the brackets' line is. */
  readonly stroke: number;
  readonly frameMargin: number;
  /** How far the brackets' top and bottom stand inside the row. */
  readonly frameInset: { readonly top: number; readonly bottom: number };
  /** The rule at the foot of each row: its thickness and colour. */
  readonly rule: { readonly height: number; readonly colour: string };
  readonly footerY: number;
  readonly footerSize: number;
}

/**
 * Each row is a slab `height` high in the row, `lean` px slanted (0: square), in the surface
 * colour, the play's in the accent with its writing in the `ink` that suits the accent. The rank
 * is a number in a circle of `rank.side` px with a ring `rank.ring` px wide inside it in the text
 * colour (in `ink` on the play's row), filled with `rank.fill`, centred `rank.x` from the
 * content's left. There is no profile picture: the name and the score line start at `nameX`; the
 * misses, the combo, the pp, the accuracy and the mods stand `fromRight` px from the content's
 * right edge (the right edge of each text; the mods' is the left edge of their slanted plate,
 * which is `mods.width` by `mods.height` with `mods.lean` of slant, on the score line). The grade
 * stands between the ring and the name. The footer is centred.
 */
export interface LeaderboardSlabs {
  readonly kind: 'slabs';
  readonly height: number;
  readonly lean: number;
  readonly rank: {
    readonly x: number;
    readonly side: number;
    readonly ring: number;
    readonly size: number;
    /** How wide the rank may be (ranks of one and two digits never fill it). */
    readonly maxWidth: number;
    /** How wide a rank of three digits is squeezed to: it stays clear of the ring. */
    readonly tightWidth: number;
    readonly fill: string;
  };
  readonly nameX: number;
  readonly nameSize: number;
  readonly ppSize: number;
  /** The size of the score line (the score, the combo, the misses, the accuracy) and of the grade. */
  readonly lineSize: number;
  readonly fromRight: {
    readonly miss: number;
    readonly combo: number;
    readonly pp: number;
    readonly mods: number;
  };
  /**
   * The grade's letters: their centre's x (between the ring and the name, on the row's middle
   * line), size and the width they are shrunk to (the widest grade, three letters, is squeezed).
   */
  readonly grade: { readonly x: number; readonly size: number; readonly maxWidth: number };
  readonly mods: {
    readonly width: number;
    readonly height: number;
    readonly lean: number;
    readonly size: number;
  };
  /** The colour of the misses. */
  readonly missColour: string;
  /** The footer's size, and its letter spacing as a share of the size. */
  readonly footer: { readonly size: number; readonly spacing: number };
  /**
   * The writing on the play's row, which is in the accent, and on the mods' plate, which is in the
   * text colour.
   */
  readonly ink: PlateInk;
}

/**
 * Each row is blocks: a cell for the rank, `rankCell` wide, and the body; the blocks are `height`
 * high in a row that is taller, and the play's row turns them over (the cell takes the accent,
 * the body the text colour, the ink goes dark: `liveMuted` for the secondary text).
 */
export interface LeaderboardBlocks extends LeaderboardPictured {
  readonly kind: 'blocks';
  readonly rankCell: number;
  readonly height: number;
  readonly liveMuted: string;
  /** The contrast the look's own theme gives the secondary text and the misses of the play's row. */
  readonly liveContrast: { readonly muted: number; readonly miss: number };
}

/**
 * Each row a plate `height` high with its top left and bottom right corners cut `cut` px; the
 * play's row is the accent in full (its ink dark, its muted ink `liveMuted`), the others the
 * surface with a thin outline.
 */
export interface LeaderboardCut extends LeaderboardPictured {
  readonly kind: 'cut';
  readonly height: number;
  readonly cut: number;
  readonly liveMuted: string;
  /** The misses of the play's row, on the accent, unless the person picked a colour for misses. */
  readonly liveMiss: string;
  /** The contrast the look's own theme gives the secondary text and the misses of the play's row. */
  readonly liveContrast: { readonly muted: number; readonly miss: number };
}
