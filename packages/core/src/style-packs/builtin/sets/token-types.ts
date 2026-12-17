/**
 * The tokens of a set of styles: everything one set says about its look that the generators
 * (`sets/<type>.ts`) read, from the theme and the type sizes to where each element puts its
 * parts. A set that draws a part another way has a `shape` of another `kind` there.
 */

import type { ComponentTheme } from '../../../theme/theme.ts';
import type { LookId } from '../../../theme/looks.ts';
import type { Backing } from './backing-token-types.ts';
import type { ModsTokens } from './mods-tokens.ts';
import type {
  HitErrorPaper,
  KeysPaper,
  LeaderboardPaper,
  PaperPalette,
  PlayerPaper,
  StrainPaper,
  TopRowPaper,
} from './paper-token-types.ts';

/** The three sizes of text of the bottom row: a label, a secondary number, a primary number. */
export interface TypeRamp {
  readonly label: number;
  readonly secondary: number;
  readonly primary: number;
}

/**
 * The colours a set uses besides the theme's: the tone of its pictures and the marks of the hit
 * error bar. They are the set's own because a theme has no role for them.
 */
export interface SetPalette {
  /** The tone a profile picture stands in with while it has none, and its initial's ink. */
  readonly standIn: string;
  readonly standInInk: string;
  /** What is written in when it is not a judgement: the slider breaks. */
  readonly neutral: string;
  /** The thin line between two counts. */
  readonly divider: string;
  /** A hit on the error bar, and the tick of the mean error. */
  readonly mark: string;
  readonly mean: string;
  /** The health's track: a role of the theme or a `#rrggbb` (the colour option's default), or `ink` for the set's ink (no option). */
  readonly track: string;
  /** A block of the keys' trail that has been let go, and a key's bar at rest. */
  readonly spent: string;
  readonly rest: string;
  /** The colours of the set's small plates; null for a set that draws none. */
  readonly plates: PlatePalette | null;
  /** What a set of paper plates draws with besides the theme's colours; left out by the other sets. */
  readonly paper?: PaperPalette;
}

/** The greys of a set's small plates (the country tag, the mods tag, a rank's block) and what is written on them. */
export interface PlatePalette {
  /** The raised small plates. */
  readonly raised: string;
  /** The ink of small text on a raised plate or a stand-in (country code, a row's initial). */
  readonly smallInk: string;
  /** The ink on a plate in the accent or in the text colour. */
  readonly onLight: string;
}

/** The numbers of the top row (stars, bpm, score, accuracy), in px of the 1920 by 1080 frame. */
export interface TopRowTokens {
  /** The size of the numbers, and the middle line they are centred on. */
  readonly size: number;
  readonly middle: number;
  readonly shape: TopRowPlain | TopRowBlocks | TopRowStacked | TopRowPaper | TopRowBracket;
}

/** The star before the star rating: the centre's x and the radius; then where the number starts. */
export interface TopRowStar {
  readonly x: number;
  readonly radius: number;
  readonly numberX: number;
}

/**
 * Numbers that stand on nothing, the grade `gradeGap` after the accuracy, written in
 * `gradeColour` (a colour expression: the grade's own, or the accent).
 */
export interface TopRowPlain {
  readonly kind: 'plain';
  readonly star: TopRowStar;
  readonly gradeGap: number;
  readonly gradeColour: string;
}

/**
 * Each number on a block that fills its box (the stars in the accent, the accuracy in the text
 * colour with the grade on a block of its own `gradeGap` after it, the rest on the surface): the
 * accuracy's block is `accuracyWidth` wide and the grade is written in `gradeInk`.
 */
export interface TopRowBlocks {
  readonly kind: 'blocks';
  readonly star: TopRowStar;
  readonly gradeGap: number;
  readonly accuracyWidth: number;
  readonly gradeInk: string;
}

/**
 * Each number under a small label that names it, both centred in the box: the label's middle
 * line is `labelY`, and the grade after the accuracy is written `gradeWeight` heavy. A star, a
 * unit or a block would repeat what the label says, so there are none.
 */
export interface TopRowStacked {
  readonly kind: 'stacked';
  readonly labelY: number;
  readonly gradeWeight: number;
}

/**
 * Each number in a frame of corner brackets (`arm` px long arms), under a small label at
 * (`labelX`, `labelY`) that names it; the numbers end `pad` px from the box's right edge. The
 * grade after the accuracy stands `gradeGap` after it, in the accent, in a room of `gradeLetter`
 * px per letter.
 */
export interface TopRowBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  readonly labelX: number;
  readonly labelY: number;
  readonly labelSize: number;
  readonly pad: number;
  readonly gradeGap: number;
  readonly gradeLetter: number;
}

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
  readonly bar: HitErrorBands | HitErrorLine | HitErrorTicks | HitErrorPaper | HitErrorBracket;
}

/** The places in a keys row, in px of its box: the trail, the speed, the key's bar and the count. */
export interface KeysTokens {
  /** A row's height and the gap between the two rows. */
  readonly row: { readonly height: number; readonly gap: number };
  /**
   * The trail's width, its blocks' inset from the row's top and bottom, the smallest block, the
   * corner radius of a block, and how much of its strength a block loses on its way to the left
   * edge (0–1).
   */
  readonly trail: {
    readonly width: number;
    readonly inset: number;
    readonly minimum: number;
    readonly radius: number;
    readonly fade: number;
  };
  /** The size and weight of the speed text, and where it ends. */
  readonly speedSize: number;
  readonly speedWeight: number;
  readonly speedRight: number;
  /** Where the unit of the speed starts when it is a small label after the number (null: it is part of the number's text). */
  readonly speedUnit: { readonly x: number } | null;
  /**
   * The key's bar, which lights while the key is down: where it is and how large. Null: the
   * shape has a button of its own for that.
   */
  readonly bar: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  /**
   * The count column: where it starts, how wide it is, the count's size, how far the count lies
   * above the row's middle, and how far the key's name lies below it (null: the name is not
   * written).
   */
  readonly count: {
    readonly x: number;
    readonly width: number;
    readonly size: number;
    readonly lift: number;
    readonly labelDrop: number | null;
    /** How far the count's right edge is from the column's. */
    readonly inset: number;
  };
  readonly shape: KeysPlain | KeysBlocks | KeysChips | KeysPaper | KeysBracket;
}

/**
 * A thin line (`track`: its place from the row's left edge and top, in `track.colour`) with a tick
 * at every press where it began, `tick` px wide, fading with its age by the trail's fade; the
 * speed (`speed.x` from the box's left edge, `speed.width` wide, `speed.unitSize` the unit) and
 * the key in corner brackets: a box `key.width` by `key.height` at `key.y` that lights while the
 * key is down (`key.pressed`), with the key's name (`key.nameSize`, `key.nameSpacing` the share of
 * the letter spacing) at `key.nameX` and the count in the box's right part.
 */
export interface KeysBracket {
  readonly kind: 'bracket';
  readonly track: { readonly x: number; readonly y: number; readonly colour: string };
  readonly tick: { readonly width: number };
  readonly speed: {
    readonly x: number;
    readonly width: number;
    readonly gap: number;
    readonly room: number;
    readonly unitY: number;
    readonly unitSize: number;
  };
  readonly key: {
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly arm: number;
    readonly pressed: string;
    readonly nameX: number;
    readonly nameSize: number;
    readonly nameSpacing: number;
    readonly countRoom: number;
    readonly countLeast: number;
  };
}

/** A row whose speed and count stand on nothing. */
export interface KeysPlain {
  readonly kind: 'plain';
}

/** A row whose speed and count stand on blocks of `fill`: the count's is its column, the speed's is `speed`. */
export interface KeysBlocks {
  readonly kind: 'blocks';
  readonly fill: string;
  readonly speed: { readonly x: number; readonly width: number };
}

/**
 * The ink for writing on a plate whose colour is not known in advance (the accent, or the theme's
 * text colour, which a user can change): the dark ink when the plate's luminance is above
 * `threshold` (0–1), the light ink when it is not. `muted` is the quieter ink of each, for the
 * secondary text. The threshold is where black and white writing are equally easy to read.
 */
export interface PlateInk {
  readonly threshold: number;
  readonly dark: { readonly ink: string; readonly muted: string };
  readonly light: { readonly ink: string; readonly muted: string };
}

/**
 * A row whose trail is slanted blocks (`lean` px), whose speed stands on a slanted plate of the
 * surface (`speed`: its place and size, its lean) and whose key is a round button `side` px wide
 * with a ring `ring` px wide in the text colour, that the key's name is written on (`size` px
 * high); the ring is inside the button's `side`. While the key is down the button is filled with
 * the accent, its name goes into `heldInk` and it shrinks to `heldScale` of its size.
 */
export interface KeysChips {
  readonly kind: 'chips';
  readonly lean: number;
  readonly speed: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly lean: number;
  };
  readonly button: {
    readonly x: number;
    readonly side: number;
    readonly ring: number;
    readonly size: number;
    readonly heldScale: number;
    readonly heldInk: PlateInk;
  };
}

/** The places in the player element, in px of its box. */
export interface PlayerInfoTokens {
  /** The picture's side and place (its middle is the box's middle line), its radius. */
  readonly avatar: {
    readonly x: number;
    readonly y: number;
    readonly side: number;
    readonly radius: number;
  };
  /** The size and weight of the initial that stands in for the picture. */
  readonly initialSize: number;
  readonly initialWeight: number;
  /** The middle line of the name, and its size. */
  readonly nameY: number;
  readonly nameSize: number;
  readonly nameWeight: number;
  readonly shape:
    PlayerPlain | PlayerBlocks | PlayerStacked | PlayerRing | PlayerPaper | PlayerBracket;
}

/**
 * The picture in corner brackets `frame.offset` px outside it (arms `frame.arm` long), the name in
 * capitals `nameSpacing` px apart, the country code in the accent and the country rank in a row
 * `leftWidth` wide from the box's left edge, and the globe mark with the global rank in a row
 * `rightWidth` wide from `rightX`; the ranks are `rankSize` px high on the line `rankY`.
 */
export interface PlayerBracket {
  readonly kind: 'bracket';
  readonly frame: { readonly offset: number; readonly arm: number };
  readonly nameSpacing: number;
  readonly rankY: number;
  readonly rankSize: number;
  readonly codeSize: number;
  readonly leftWidth: number;
  readonly rightX: number;
  readonly rightWidth: number;
}

/**
 * The picture is a circle in a ring of the accent `ring` px wide, outside the picture, that swells
 * with the beat (`pulse`: how much, as a share of its size, at the beat's start), and an outer
 * ring, `kiaiRing` px wide, that swells away from it and fades out on every beat of a kiai
 * section; the outer ring grows by `kiaiGrowth` (a share of its size) over a beat and starts
 * `kiaiGap` px outside the picture's ring. Each rank is a slanted light block `rank.width` by
 * `rank.height` (its middle on the line `rank.y`, `rank.edge` px from the box's end) with its
 * number, `rank.lean` px of slant and its text `rank.size` px high, in the ink of the plates.
 */
export interface PlayerRing {
  readonly kind: 'ring';
  readonly ring: number;
  readonly pulse: number;
  readonly kiaiRing: number;
  readonly kiaiGrowth: number;
  readonly kiaiGap: number;
  readonly rank: {
    readonly width: number;
    readonly height: number;
    readonly y: number;
    readonly edge: number;
    readonly lean: number;
    readonly size: number;
  };
}

/**
 * A player drawn on nothing: the ranks stand `rankGap` from the picture, on `rankY`, the country
 * rank with the country code in a `tag` (its size, its radius and the size of the code).
 */
export interface PlayerPlain {
  readonly kind: 'plain';
  readonly rankGap: number;
  readonly rankY: number;
  readonly tag: {
    readonly width: number;
    readonly height: number;
    readonly radius: number;
    readonly codeSize: number;
  };
}

/**
 * The ranks each a number (`numberSize` px, on the line `numberY`) under a small label that
 * names it (on the line `labelY`), centred `offset` px either side of the picture's middle; the
 * country code is part of its label. The picture has no frame and the name stands on nothing.
 */
export interface PlayerStacked {
  readonly kind: 'stacked';
  readonly offset: number;
  readonly labelY: number;
  readonly numberY: number;
  readonly numberSize: number;
}

/**
 * The picture has a frame (`pad` px of the surface round it) with a bar of the accent under it,
 * the name stands on a block, and each rank on a raised block `rankGap` from the frame with its
 * small label (the country code, "GLOBAL").
 */
export interface PlayerBlocks {
  readonly kind: 'blocks';
  readonly rankGap: number;
  readonly pad: number;
  readonly bar: number;
  readonly name: { readonly width: number; readonly height: number };
  readonly rank: {
    readonly width: number;
    readonly y: number;
    readonly height: number;
    /** The gap between the number and its label, and the padding at either end of the block. */
    readonly gap: number;
    readonly pad: number;
    /** What the labels may take of the block (the number is squeezed to the rest). */
    readonly labels: { readonly country: number; readonly global: number };
  };
}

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
  /** The mods tag's size. */
  readonly mods: { readonly width: number; readonly height: number };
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
  /** What the details leave free at the right of the row, and the room of the name beside the pp. */
  readonly detailsFree: number;
  readonly nameFree: number;
  readonly modsColumn: number;
  readonly modsText: { readonly size: number; readonly room: number; readonly least: number };
  readonly arm: number;
  readonly frameMargin: number;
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
}

/** The combo and pp elements: what the combo's unit is, how it pops and what a break does. */
export interface CounterTokens {
  /** The mark after the combo (`x`); where and in what colour it is written is `markPlace`. */
  readonly comboMark: string;
  /**
   * Where the mark stands: in the text after the highest combo (`text`), in the accent as a text
   * of its own after the highest combo (`accent-end`), or in the accent right after the number,
   * with the plain mark again after the highest combo (`accent-number`).
   */
  readonly markPlace: 'text' | 'accent-end' | 'accent-number';
  /** `accent`: the pp's unit is a text of its own in the accent colour; left out: it ends the secondary text. */
  readonly ppUnit?: 'accent';
  /** The size the number starts at when the combo rises (it settles back to 1), and how long that takes. */
  readonly pop: { readonly scale: number; readonly duration: number; readonly easing: string };
  /** The colour a combo break flashes: a colour expression, `theme.judgement.miss` for red. */
  readonly breakColour: string;
  /**
   * What a combo break flashes red: the combo's number (`text`), the plate under it (a set with a
   * plate, `plate`), or the number, with the whole line of numbers shaking and a red frame that
   * grows from inside the plate to its edge as it fades (a `BreakBurst`).
   */
  readonly breakFlash: 'text' | 'plate' | BreakBurst;
}

/**
 * The shake and the frame of a combo break: the line of numbers moves to the three `shake`
 * offsets (px) over `shakeMs`, and the frame, `line` px wide inside its rectangle, starts as the
 * plate's size divided by `growth` and grows to the plate's size over `burstMs` as it fades out.
 */
export interface BreakBurst {
  readonly kind: 'burst';
  readonly growth: number;
  readonly line: number;
  readonly shake: readonly [number, number, number];
  readonly shakeMs: number;
  readonly burstMs: number;
}

/** The health element: its bars' default colours, and how they are drawn (`shape`). */
export interface HealthTokens {
  /** The colour of the bar: a role of the theme (the option's default), or the set's ink. */
  readonly fill: 'accent' | 'text' | 'ink';
  /** The colour below the threshold, and the threshold in per cent. */
  readonly danger: string;
  readonly dangerAt: number;
  /** How strong the track shows, 0–1: it is the track option's colour at that opacity. */
  readonly trackAlpha: number;
  readonly shape: HealthCurve | HealthFrame | HealthChips | HealthScale;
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
  /** A paper frame: the second ink stands this many px beside each frame, which is that much narrower. */
  readonly off?: number;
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

/** The strain graph: drawn as areas or as bars, as `shape` says. */
export interface StrainGraphTokens {
  readonly shape: StrainAreas | StrainBars | StrainPaper | StrainLines;
}

/** Aim, speed and reading as filled areas, the part not played yet dimmed, with a legend under them. */
export interface StrainAreas {
  readonly kind: 'areas';
  /** The default colours of the three skills. */
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  /** The colour drawn over the part of the graph not played yet. */
  readonly dim: string;
  /** The line that marks where the play is. */
  readonly playhead: string;
  /** The height of the strip under the graph that holds the legend, in px. */
  readonly legendHeight: number;
}

/**
 * The three skills as lines over the sections of the beatmap, in brackets, with a scale of ticks
 * under the chart. The chart stands `inset.x` px from the left and `inset.y` from the top, `height`
 * high; the lines are `aimWidth`, `speedWidth` and `readingWidth` px thick, and the part not played
 * is drawn again at `unplayedOpacity`. A legend in the top right of the brackets (`arm` px long)
 * names the skills by the short names in `names`; the title is `title.size` px high on the line
 * `title.y`. Three lines divide the chart in four, `grid` in colour; the scale has `scaleTicks`
 * ticks, a long one every `scaleEvery`. The playhead is `playhead.width` px wide and `playhead.overhang`
 * px longer than the chart each way, with a triangle `playhead.tip` px wide above it.
 * The colours are the options' defaults: roles of the theme.
 */
export interface StrainLines {
  readonly kind: 'lines';
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  readonly inset: { readonly x: number; readonly y: number };
  readonly height: number;
  readonly arm: number;
  readonly aimWidth: number;
  readonly speedWidth: number;
  readonly readingWidth: number;
  readonly unplayedOpacity: number;
  readonly grid: string;
  readonly scaleTicks: number;
  readonly scaleEvery: number;
  readonly title: { readonly size: number; readonly y: number };
  readonly legend: {
    readonly y: number;
    readonly height: number;
    readonly gap: number;
    readonly swatch: { readonly width: number; readonly height: number; readonly drop: number };
    readonly nameSize: number;
    readonly nameGap: number;
    readonly nameY: number;
    readonly names: readonly [string, string, string];
  };
  readonly playhead: { readonly width: number; readonly overhang: number; readonly tip: number };
}

/**
 * The strain cut into bars: `count` of them (the option's default), `inset` px in from the edges,
 * `gap` apart, the played ones in `fill`, with a `title` strip above (the legend), the bars not
 * played yet in `unplayed` and a line in `playheadFill` (its width and reach are `playhead`)
 * where the play is. The top of each bar is the part of it that reading makes up, in `reading`
 * (the option's default). The colours are colour expressions (the ink, the accent, a `#rrggbb`).
 */
export interface StrainBars {
  readonly kind: 'bars';
  readonly count: number;
  readonly inset: { readonly x: number; readonly y: number };
  readonly gap: number;
  /**
   * The title strip's height, where its words start and their size, the side of the square in
   * the accent between the two words (null: none), and whether the skills after it are always in
   * capitals like the name (otherwise they follow the theme's letter case).
   */
  readonly title: {
    readonly height: number;
    readonly x: number;
    readonly size: number;
    /** The size of the skills written after the name. */
    readonly skillsSize: number;
    readonly swatch: number | null;
    readonly capitalSkills: boolean;
  };
  /** The playhead's width, and how far it stops short of the chart's top and bottom. */
  readonly playhead: { readonly width: number; readonly inset: number };
  readonly fill: string;
  readonly unplayed: string;
  /** The default colour of the reading segment; a theme role or a `#rrggbb`, as an option takes it. */
  readonly reading: string;
  readonly playheadFill: string;
  /**
   * Whether the chart and the title stand on plates of the surface, the title with a mark in the
   * accent before it; without them the bars stand on nothing.
   */
  readonly plates: boolean;
}

/**
 * A set whose writing follows one option of every pack, `ink` (a colour that starts as the
 * theme's text colour), instead of the theme's text and muted colours: on a light background the
 * theme's text turns dark and the whole set with it, and an element can be given another ink on
 * its own. The set's other colours that are the ink (a rule, a track) are written with
 * `var(--ink)` in its tokens.
 */
export interface SetInk {
  /** How much of the ink the secondary text shows, from 0 to 1. */
  readonly muted: number;
}

export interface SetTokens {
  /** The set's id in the ids of its packs (`arc` in `score.arc`). */
  readonly id: LookId;
  /** The set's name, which is the name of each of its packs. */
  readonly name: string;
  /** What the set's layout preset says about itself. */
  readonly description: string;
  /** The component theme the set comes with (its `baseId` is the set's id). */
  readonly theme: Readonly<ComponentTheme>;
  /**
   * The letter spacing, in em, the set's labels were made for: the widest spacing of the themes
   * the built-in layout presets draw the set with. The labels that would run into something at a
   * wider spacing say so (`fitSpacing`) and are drawn smaller instead of wider.
   */
  readonly fitSpacing: number;
  /**
   * The hard shadow under the set's text, offset right and down and not blurred; null for a set
   * whose text stands without one. The theme's own text shadow is off in the set's theme.
   */
  readonly shadow: { readonly x: number; readonly y: number } | null;
  /**
   * The thin edge round every text of the set, so that it reads on any picture; null for a set
   * whose text has none.
   */
  readonly outline: { readonly width: number; readonly colour: string } | null;
  /** How far the sides of the set's slanted plates lean, in px. */
  readonly slant: number;
  readonly ramp: TypeRamp;
  /** What stands under the combo, the pp and the hit error panel. */
  readonly backing: Backing;
  /** The ink of the set's writing; null for a set that writes in the theme's text and muted colours. */
  readonly ink: SetInk | null;
  /** The weight of the set's numbers (the counters, the top row, the hit error's counts). */
  readonly numberWeight: number;
  /** The weight of the primary number of a counter (the combo, the pp). */
  readonly primaryWeight: number;
  /** The weight of the small labels. */
  readonly labelWeight: number;
  readonly palette: SetPalette;
  readonly topRow: TopRowTokens;
  readonly hitError: HitErrorTokens;
  readonly keys: KeysTokens;
  readonly playerInfo: PlayerInfoTokens;
  readonly leaderboard: LeaderboardTokens;
  readonly health: HealthTokens;
  readonly strainGraph: StrainGraphTokens;
  readonly counters: CounterTokens;
  readonly mods: ModsTokens;
  /** The units written after the tempo and the pp, with the space before them if there is one. */
  readonly units: { readonly bpm: string; readonly pp: string };
  /** The separator of the score's thousands, which its option starts with. */
  readonly scoreSeparator: 'space' | 'comma';
  /** Whether names are set in capitals. */
  readonly capitals: boolean;
  /**
   * Whether the player's name is written in the theme's display font, slanted (a set whose theme
   * has a serif there): the ranks of the leaderboard and its footer are too.
   */
  readonly displayFace: boolean;
}
