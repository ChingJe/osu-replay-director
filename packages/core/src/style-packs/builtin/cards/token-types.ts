/**
 * The tokens of a look of the cards: everything one look says about its shapes that the
 * generators and their parts (`parts/`) read. Fonts, colours and the corner radius come from the
 * component theme, so a card follows the theme it is shown in; the tokens hold what a theme has
 * no role for: how a plate is cut, how a picture is framed, how a bar or a chart is drawn. A part
 * that draws a shape another way has a token of another `kind` there; the parts switch on `kind`
 * (the same way the sets of the HUD do), so a further look is added by tokens and by the cases
 * of the parts it draws differently.
 */

import type { LookId } from '../../../theme/looks.ts';
import type { ComponentTheme } from '../../../theme/theme.ts';
import type { BracketLine, BracketTag } from '../bracket-draw.ts';
import type {
  BracketCounts,
  BracketFrame,
  CardBracket,
  LabelBrackets,
  ReticleGrade,
  TickBars,
} from './card-bracket-tokens.ts';
import type {
  BlockBarInks,
  CardPaper,
  PaperChips,
  PaperCounts,
  TopPlayPaper,
} from './card-paper-tokens.ts';

/** What a card's background clip starts with (see the pack's `scene.background`). */
export interface CardBackground {
  readonly blur: number;
  readonly dim: number;
  readonly colour: string;
}

/** A shadow under text: where it falls and how dark it is (black at `alpha`). */
export interface HardShadow {
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/**
 * The banner at the top of a card: a picture under a tint, with a rule along its foot. `plate`: a
 * plate with rounded upper corners (`radiusCap` of the card) and a rule `rule` px high at its
 * foot; `cut`: a plate with its upper left corner cut `cut` px; `lines`: no plate, the picture
 * between a line over it and a line under it; `frame`: the picture alone with the corner brackets
 * `frame` round it.
 */
export type BannerTokens =
  | (BannerBase & { readonly kind: 'plate' | 'cut' | 'lines' })
  | (BannerBase & { readonly kind: 'frame'; readonly frame: BracketFrame });

/** What every kind of banner has. */
interface BannerBase {
  readonly rule: number;
  readonly cut: number;
  /** The tint over the picture: a colour expression. */
  readonly tint: string;
}

/** The panel under a banner. */
export type PanelTokens = PlainPanel | CornersPanel;

interface PlainPanel {
  /**
   * `plate`: solid, lower corners rounded; `cut`: lower right corner cut `cut` px; `lines`: no fill, a
   * line at its foot; `corners`: no fill, brackets at its two lower corners; `outlined`: solid, the
   * upper left and lower right corners cut `cut` px, with a thin outline and the accent in the upper
   * left cut.
   */
  readonly kind: 'plate' | 'cut' | 'lines' | 'outlined';
  readonly cut: number;
  /** How far below the banner the panel starts, px. */
  readonly gap: number;
}

/** The panel with no fill and the brackets `corners` at its two lower corners. */
interface CornersPanel {
  readonly kind: 'corners';
  readonly cut: number;
  readonly gap: number;
  readonly corners: BracketLine;
}

/** The player's picture. */
export type AvatarTokens =
  | PlainAvatar
  | (Omit<PlainAvatar, 'kind'> & { readonly kind: 'bracket'; readonly frame: BracketFrame });

interface PlainAvatar {
  /**
   * `rounded`: a square with rounded corners (at most `radiusCap`) and a hard shadow `drop` px
   * below it; `framed`: a black frame and a bar of the accent colour under it; `ring`: a disc in
   * a ring of the accent colour on a hard shadow; `bracket`: a square in the corner brackets
   * `frame`; `cut`: a frame with its upper left and lower right corners cut and an outline, and
   * the accent in the upper left cut.
   */
  readonly kind: 'rounded' | 'framed' | 'ring' | 'cut';
  readonly radiusCap: number;
  readonly drop: number;
}

/** The small labels (a country code, "Score") and the large ones (pp, FAILED). */
export type LabelTokens =
  PlainLabel | (Omit<PlainLabel, 'kind'> & { readonly kind: 'bracket' } & LabelBrackets);

interface PlainLabel {
  /**
   * `slanted`: a parallelogram that leans by `slant` times the text's size; `square`: a plain
   * block; `outline`: a 1 px outline round the text (a large one is a line under it);
   * `bracket`: the text in corner brackets, in the accent; `cut`: a plate with its upper left and
   * lower right corners cut (the "Score" tag on a raised plate, the others in the accent).
   */
  readonly kind: 'slanted' | 'square' | 'outline' | 'cut';
  readonly slant: number;
  /** The hard shadow under a large label, px (0: none). */
  readonly bigShadow: number;
}

/**
 * The four small difficulty meters of the results: `tint`: a track in the meter's colour at `alpha`
 * under its fill, both with corners of `radius`; `paper`: the track in `track` on paper with the
 * second ink `off` px beside it; `ticks`: a row of ticks in the meter's colour (`TickBars`).
 */
type MeterTokens =
  | { readonly kind: 'tint'; readonly radius: number; readonly alpha: number }
  | {
      readonly kind: 'paper';
      readonly radius: number;
      readonly track: string;
      readonly off: number;
      readonly secondInk: string;
    }
  | ({ readonly kind: 'ticks' } & TickBars);

/** What the results card alone draws: the difficulty meters, and the size of the texts after the pp label and the gap before them. */
export interface ResultsTokens {
  readonly meters: MeterTokens;
  readonly ppTrail: { readonly size: number; readonly gap: number };
}

/** A plate and what is written on it: colour expressions. */
interface PlateInks {
  readonly fill: string;
  readonly ink: string;
}

/**
 * The colours of the pieces whose colour no part and no theme role decides, so each look picks its
 * own: the "Score" tag of the results, the grade's letter, the player's country code, the beatmap's
 * version in the player card's now-playing line and the star rating of the beatmap card.
 */
export interface CardInks {
  readonly scoreTag: PlateInks;
  readonly gradeLetter: string;
  readonly country: PlateInks;
  readonly version: string;
  readonly stars: PlateInks;
}

/**
 * The mods of the play: `chip`: a plate in the colour of the kind (rounded at most `radiusCap`);
 * `paperChip`: that plate on paper with the second ink beside it (`PaperChips`); `outline`: its
 * colour as an outline and as the text; `slanted`: a parallelogram; `bracket`: the text in the
 * colour of the kind between corner brackets.
 */
export type ModTokens =
  | { readonly kind: 'chip' | 'outline' | 'slanted'; readonly radiusCap: number }
  | ({ readonly kind: 'paperChip'; readonly radiusCap: number } & PaperChips)
  | ({ readonly kind: 'bracket'; readonly radiusCap: number } & BracketLine);

/**
 * The rows of facts ("98.41% accuracy | 84,231 plays") and what stands between two facts: `rules`:
 * a 1 px line `extra` px higher than the figures; `square`: an accent square; `slash`: an accent
 * slash; `dots`: an accent dot `side` px across.
 */
export type FactTokens =
  | { readonly kind: 'rules' | 'square' | 'slash'; readonly extra: number }
  | { readonly kind: 'dots'; readonly extra: number; readonly side: number };

/**
 * The CS, AR, OD and HP bars: `fill`: a label, then a rounded track with a coloured fill and a
 * white tick for the base value; `block`: a label block, a black track with a white fill and a
 * block with the figure, in `inks`; `thin`: the label over a hairline track with a thin fill
 * (`line`); `chips`: twenty slanted chips.
 */
export type BarTokens =
  | (BarShape & { readonly kind: 'fill' | 'chips' })
  | (BarShape & { readonly kind: 'block'; readonly inks: BlockBarInks })
  | (BarShape & { readonly kind: 'thin'; readonly line: ThinBarLine });

interface BarShape {
  readonly height: number;
  readonly radiusCap: number;
  readonly labelWidth: number;
}

/** The hairline track of a thin bar and its fill: their colours, and the fill's top (px from the bar's) and height. */
interface ThinBarLine {
  readonly track: string;
  readonly fill: string;
  readonly y: number;
  readonly height: number;
}

/** The line charts (plays per month, difficulty over time). */
export interface CurveTokens {
  /** `area`: an area under a line; `columns`: `bins` columns; `line`: a line alone. */
  readonly kind: 'area' | 'columns' | 'line';
  readonly lineWidth: number;
  /** The opacity of the area under the line of the first series. */
  readonly fill: number;
  /** The columns the chart is cut into, and their hard shadow (px; 0: none). */
  readonly bins: number;
  readonly shadow: number;
  /** The colour of a single series, and of the marks of the highest month (`accent`, `text` or `white`). */
  readonly colour: 'accent' | 'text';
  readonly peak: 'accent' | 'white';
  /** The marker of the highest month is drawn (a dot at the top of a line or an area). */
  readonly dot: boolean;
  /** The plays per month are drawn as a stepped line `width` px wide, whatever the other charts are. */
  readonly plays?: { readonly kind: 'steps'; readonly width: number };
  /** The depth of the pointed top of a column, px; none: flat. */
  readonly shard?: number;
}

/** The four counts of the judgements (300, 100, 50, Miss). */
export type JudgementTokens =
  | PlainJudgements
  | (Omit<PlainJudgements, 'kind'> & { readonly kind: 'brackets'; readonly counts: BracketCounts })
  | (Omit<PlainJudgements, 'kind'> & { readonly kind: 'paperTile' } & PaperCounts);

interface PlainJudgements {
  /**
   * `slanted`: parallelograms in the judgement's colour; `tile`: surface blocks with the label
   * in the colour; `paperTile`: those blocks on paper with the label on a plate of the colour
   * (`PaperCounts`); `rules`: figures between thin vertical lines; `shadowed`: slanted surface
   * blocks on a hard shadow with a bar of the colour on top; `brackets`: figures in the corner
   * brackets `counts`; `cut`: tiles with two corners cut and an outline.
   */
  readonly kind: 'slanted' | 'tile' | 'rules' | 'shadowed' | 'cut';
  readonly slant: number;
}

/** The frame of the grade on the results. */
export type GradeTokens =
  PlainGrade | (Omit<PlainGrade, 'kind'> & { readonly kind: 'reticle' } & ReticleGrade);

interface PlainGrade {
  /**
   * `ring`: a circle with a light ring `ring` px wide on a shadow; `square`: a square with a
   * black frame and an accent bar; `thin`: a circle with thin lines round it; `thick`: a circle
   * in a thick ring of the accent colour on a hard shadow; `reticle`: a square in brackets with a
   * ring of ticks round the letter (`ReticleGrade`); `diamond`: the picture in a square turned on
   * its corner, with a light outline.
   */
  readonly kind: 'ring' | 'square' | 'thin' | 'thick' | 'diamond';
  readonly ring: number;
}

/**
 * The row of the player's best scores that stands for this play: `tint`: a tint of the accent
 * under the row and a bar at its left; `block`: every row a block, this one in the text colour;
 * `dash`: a short accent line before the row; `brackets`: corner brackets round the row;
 * `slanted`: slanted blocks, this one in the accent; `paper`: this row alone on a plate of paper
 * with the second ink beside it (`TopPlayPaper`); `cut`: this row alone on a raised plate with
 * two cut corners and an outline.
 */
export type TopPlayTokens =
  | {
      readonly kind: 'tint' | 'block' | 'dash' | 'brackets' | 'slanted' | 'cut';
      readonly bar: number;
    }
  | TopPlayPaper;

/** The colours the skills are drawn in on the results' difficulty chart. */
export interface SkillTokens {
  /** Colour expressions, or `accent` / `text` / `muted` for the card's own. */
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  readonly flashlight: string;
}

/**
 * A heading of a list or a figure ("Top plays", "This map"): `text`: the text alone; `bracket`:
 * the text in the corner brackets `tag`; `plate`: the text on a raised plate of `fill` with two
 * corners cut `cut` px, `side` px of plate either side of the text, written in `ink`; `paper`: the
 * text on a plate of the accent `height` high, `side` px of plate either side of it, with the
 * second ink's copy of the plate slipped `off` px beside it.
 */
export type CaptionTagTokens =
  | { readonly kind: 'text' }
  | { readonly kind: 'bracket'; readonly tag: BracketTag }
  | {
      readonly kind: 'plate';
      readonly cut: number;
      readonly side: number;
      readonly fill: string;
      readonly ink: string;
    }
  | {
      readonly kind: 'paper';
      readonly side: number;
      readonly height: number;
      readonly off: number;
      readonly secondInk: string;
    };

/** The star rating on a chip in its colour with two cut corners (`cut` px) and a diamond before the number. */
export interface StarChipTokens {
  readonly cut: number;
}

/** Where the difficulty chart's title, key and chart stand in a layout of the results: px of the card (the chart's an expression where it moves). */
interface ChartPlace {
  readonly titleY: number;
  readonly keyY: number;
  readonly chartY: number | string;
}

/** The plate the difficulty chart stands on in a layout: its place and size, px of the card (the height may be an expression), and where the parts stand on it. */
export interface ChartPlate extends ChartPlace {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number | string;
}

/** The difficulty chart's title, and its key of the skills: the gap between entries, each entry's swatch and name. */
interface ChartWriting {
  readonly title: { readonly size: number; readonly weight: number; readonly colour: string };
  readonly key: {
    readonly gap: number;
    readonly swatch: {
      readonly width: number;
      readonly height: number;
      readonly y: number;
      readonly radius: number;
      /** A diamond as wide as `width` and `height`, in place of a rectangle. */
      readonly diamond?: true;
    };
    readonly name: { readonly size: number; readonly weight: number; readonly colour: string };
  };
}

/** A difficulty chart on a plate in each layout; the key's names stand on the line `key.name.y`. */
interface PlatedChart extends ChartWriting {
  readonly scores: ChartPlate;
  readonly graph: ChartPlate;
  readonly key: ChartWriting['key'] & { readonly name: { readonly y: number } };
}

/**
 * The difficulty chart of the results, in the layout with the best scores (`scores`) and in the
 * other one (`graph`): `plain`: straight on the card; `paper`: on a plate of paper with the second
 * ink `off` px beside it; `frame`: on a plate with two cut corners (`cut` px) and an outline. On a
 * plate the title and the key's names are captions that fit the letter spacing.
 */
export type ChartTokens =
  | (ChartWriting & {
      readonly kind: 'plain';
      readonly scores: ChartPlace;
      readonly graph: ChartPlace;
    })
  | PlatedChartTokens;

/** The difficulty chart on a plate (`ChartTokens`). */
export type PlatedChartTokens =
  | (PlatedChart & { readonly kind: 'paper'; readonly off: number; readonly secondInk: string })
  | (PlatedChart & { readonly kind: 'frame'; readonly cut: number });

export interface CardTokens {
  /** The look's id: the last part of the ids of its packs (`builtin:playerCard.arc`). */
  readonly id: LookId;
  readonly name: string;
  readonly description: string;
  /** The theme the look is made for: its layout preset's. */
  readonly theme: Readonly<ComponentTheme>;
  /**
   * The letter spacing, in em, the look's labels were made for: the widest spacing of the themes
   * the built-in layout presets draw the look with. The labels that would run into something at a
   * wider spacing say so (`fitSpacing`) and are drawn smaller instead of wider.
   */
  readonly fitSpacing: number;
  readonly background: CardBackground;
  /** The corner radius is the theme's, at most this. */
  readonly radiusCap: number;
  readonly textShadow: HardShadow | null;
  /** The colour of the thin lines of the card. */
  readonly rule: string;
  readonly banner: BannerTokens;
  readonly panel: PanelTokens;
  readonly avatar: AvatarTokens;
  readonly label: LabelTokens;
  readonly mod: ModTokens;
  readonly facts: FactTokens;
  readonly bars: BarTokens;
  readonly curve: CurveTokens;
  readonly judgements: JudgementTokens;
  readonly grade: GradeTokens;
  readonly topPlay: TopPlayTokens;
  readonly skills: SkillTokens;
  readonly inks: CardInks;
  readonly captionTag: CaptionTagTokens;
  readonly chart: ChartTokens;
  readonly results: ResultsTokens;
  /** The sizes of the name and of the rank on the player card. */
  readonly sizes: { readonly name: number; readonly rank: number };
  /**
   * The titles over the charts and the ranked line are captions (the theme's capitals and
   * letter spacing); else they are written in italic.
   */
  readonly captions: boolean;
  /** The lines in the corners of the results card (the pp source, the credit) are written as typed, not as captions. */
  readonly plainFooter?: true;
  /** A pp text longer than this many characters leaves no room beside its label: the full-combo pp stands under it. */
  readonly fcBelow?: number;
  /** Titles and names in the display font are italic. */
  readonly displayItalic: boolean;
  /** The weight of the heavy text (800 and up) in the display and numbers fonts; null: as written. */
  readonly weights: { readonly display: number | null; readonly numbers: number | null };
  /** When given, every text of a font is written at that weight, whatever the part says. */
  readonly flatWeights?: {
    readonly display: number;
    readonly numbers: number;
    readonly body: number;
  };
  /**
   * The advance widths of the look's number font at the weight its figures are drawn in, as a
   * share of the text's size: the widest digit (what a rank is estimated by when no overlap may
   * be possible), the average digit (what the share of the name and the rank is worked out
   * from) and the comma. Measured with the font files the application bundles
   * (`packages/web/src/fonts`), loaded in Chromium and drawn by the renderer: Nunito 800 or 900
   * (arc, arcade) has digits of one width, 0.60, and the comma 0.27; Saira Semi Condensed 800
   * (block) 0.59 for the widest digit, 0.54 on average, comma 0.29; Outfit 300 (hairline) 0.66
   * (the zero) for the widest, 0.54 on average, comma 0.27. Outfit 900 would be 0.68 and 0.29,
   * Saira 900 0.59 and 0.31: a look that draws its figures that heavy needs its widths measured
   * again.
   */
  readonly figures: FigureWidths;
  /**
   * The average advance of a letter of a name in the look's display font, at the weight and
   * slant the name is drawn in, as a share of the size: the mean over forty names of mixed case
   * and 4 to 11 characters (nothing but Latin letters and a digit or an underscore here and
   * there), drawn by the renderer with the bundled fonts: 0.55 for Nunito 900 (arc), 0.56 for
   * Nunito 900 (arcade), 0.48 for Saira Semi Condensed 800 (block) and for Newsreader italic 400
   * (hairline). A name of wide capitals is wider than this says; the name is then made smaller
   * to fit the room it has, so the estimate is only what decides the share of the rank.
   */
  readonly nameGlyph: number;
  /**
   * How far the letters of the display and of the body font rise above their baseline, as a
   * share of the text's size: where the baseline of a text that is placed by it (a row of texts
   * that shrink by different amounts) stands. Measured as the renderer measures a font, with the
   * font files the application bundles loaded in Chromium, at the sizes the cards write (22 to
   * 64 px); the renderer rounds the rise to whole pixels, so another size is good to about 1 px.
   */
  readonly ascents: { readonly display: number; readonly body: number };
  /** What the look adds to print on paper; the other looks leave this out. */
  readonly paper?: CardPaper;
  /** The look's own plate for the star rating; the others leave this out. */
  readonly starChip?: StarChipTokens;
  /** What the look adds to draw in corner brackets; the other looks leave this out. */
  readonly bracket?: CardBracket;
}

/** The advance widths a figure is estimated from; see `CardTokens.figures`. */
export interface FigureWidths {
  /** The widest digit. */
  readonly digit: number;
  /** The average digit. */
  readonly average: number;
  readonly comma: number;
}
