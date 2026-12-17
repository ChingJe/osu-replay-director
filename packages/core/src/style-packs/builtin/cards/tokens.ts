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
import { CUT_COLOURS } from '../cut-draw.ts';
import { RISO_INKS } from '../riso-inks.ts';
import { ACCENT, RULE_COLOUR } from './expr.ts';
import type { BracketLine } from '../bracket-draw.ts';
import type { CardBracket } from './card-bracket-tokens.ts';
import type { BlockBarInks, CardPaper, ResultsCardPaper } from './card-paper-tokens.ts';
import {
  ARC_THEME,
  ARCADE_THEME,
  BLOCK_THEME,
  HAIRLINE_THEME,
  FACET_THEME,
  RISO_THEME,
  VISOR_THEME,
} from '../../../theme/theme.ts';
import type { ComponentTheme } from '../../../theme/theme.ts';

/** What a card's background clip starts with (see the pack's `scene.background`). */
export interface CardBackground {
  readonly blur: number;
  readonly dim: number;
  readonly colour: string;
}

/** The soft, dark background of cards on plates: the beatmap's picture, blurred and dimmed. */
const CARD_BACKGROUND: CardBackground = { blur: 28, dim: 0.7, colour: '#0c1220' };

/** The flat, dark background of the cards of the other looks: near black, blurred and very dark. */
const FLAT_BACKGROUND: CardBackground = { blur: 32, dim: 0.82, colour: '#0c0c0e' };

/** A shadow under text: where it falls and how dark it is (black at `alpha`). */
export interface HardShadow {
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
}

/** The banner at the top of a card: a picture under a tint, with a rule along its foot. */
export interface BannerTokens {
  /**
   * `plate`: a plate with rounded upper corners (`radiusCap` of the card) and a rule `rule` px
   * high at its foot; `cut`: a plate with its upper left corner cut `cut` px; `lines`: no plate,
   * the picture between a line over it and a line under it; `frame`: the picture alone with
   * corner brackets round it.
   */
  readonly kind: 'plate' | 'cut' | 'lines' | 'frame';
  readonly rule: number;
  readonly cut: number;
  /** The tint over the picture: a colour expression. */
  readonly tint: string;
}

/** The panel under a banner. */
export interface PanelTokens {
  /** `plate`: solid, lower corners rounded; `cut`: lower right corner cut `cut` px; `lines`: no fill, a line at its foot; `corners`: no fill, brackets at its two lower corners; `outlined`: solid, the upper left and lower right corners cut `cut` px, with a thin outline and the accent in the upper left cut. */
  readonly kind: 'plate' | 'cut' | 'lines' | 'corners' | 'outlined';
  readonly cut: number;
}

/** The player's picture. */
export interface AvatarTokens {
  /**
   * `rounded`: a square with rounded corners (at most `radiusCap`) and a hard shadow `drop` px
   * below it; `framed`: a black frame and a bar of the accent colour under it; `ring`: a disc in
   * a ring of the accent colour on a hard shadow; `bracket`: a square in corner brackets; `cut`:
   * a frame with its upper left and lower right corners cut and an outline, and the accent in
   * the upper left cut.
   */
  readonly kind: 'rounded' | 'framed' | 'ring' | 'bracket' | 'cut';
  readonly radiusCap: number;
  readonly drop: number;
}

/** The small labels (a country code, "Score") and the large ones (pp, FAILED). */
export interface LabelTokens {
  /**
   * `slanted`: a parallelogram that leans by `slant` times the text's size; `square`: a plain
   * block; `outline`: a 1 px outline round the text (a large one is a line under it);
   * `bracket`: the text in corner brackets, in the accent; `cut`: a plate with its upper left and
   * lower right corners cut (the "Score" tag on a raised plate, the others in the accent).
   */
  readonly kind: 'slanted' | 'square' | 'outline' | 'bracket' | 'cut';
  readonly slant: number;
  /** The hard shadow under a large label, px (0: none). */
  readonly bigShadow: number;
  /** The colour of the country code's plate: the surface, or the text colour. */
  readonly country: 'surface' | 'paper';
}

/**
 * The mods of the play: `chip`: a plate in the colour of the kind (rounded at most `radiusCap`);
 * `outline`: its colour as an outline and as the text; `slanted`: a parallelogram; `bracket`: the
 * text in the colour of the kind between corner brackets.
 */
export type ModTokens =
  | { readonly kind: 'chip' | 'outline' | 'slanted'; readonly radiusCap: number }
  | ({ readonly kind: 'bracket'; readonly radiusCap: number } & BracketLine);

/** The rows of facts ("98.41% accuracy | 84,231 plays"). */
export interface FactTokens {
  /** `rules`: a 1 px line `extra` px higher than the figures; `square`: an accent square; `slash`: an accent slash; `dots`: an accent dot. */
  readonly kind: 'rules' | 'square' | 'slash' | 'dots';
  readonly extra: number;
}

/** The CS, AR, OD and HP bars. */
export interface BarTokens {
  /**
   * `fill`: a label, then a rounded track with a coloured fill and a white tick for the base value;
   * `block`: a label block, a black track with a white fill and a block with the figure;
   * `thin`: the label over a hairline track with a thin fill; `chips`: twenty slanted chips.
   */
  readonly kind: 'fill' | 'block' | 'thin' | 'chips';
  readonly height: number;
  readonly radiusCap: number;
  readonly labelWidth: number;
  /** The colours of the `block` kind; null for the others. */
  readonly inks: BlockBarInks | null;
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
  /** `steps`: the plays per month are drawn as a stepped line, whatever the other charts are. */
  readonly plays?: 'steps';
  /** The depth of the pointed top of a column that stands alone (not stacked on another series), px; none: flat. */
  readonly shard?: number;
}

/** The four counts of the judgements (300, 100, 50, Miss). */
export interface JudgementTokens {
  /**
   * `slanted`: parallelograms in the judgement's colour; `tile`: surface blocks with the label
   * in the colour; `rules`: figures between thin vertical lines; `shadowed`: slanted surface
   * blocks on a hard shadow with a bar of the colour on top; `brackets`: figures in corner brackets;
   * `cut`: tiles with two corners cut and an outline.
   */
  readonly kind: 'slanted' | 'tile' | 'rules' | 'shadowed' | 'brackets' | 'cut';
  readonly slant: number;
}

/** The frame of the grade on the results. */
export interface GradeTokens {
  /**
   * `ring`: a circle with a light ring `ring` px wide on a shadow; `square`: a square with a
   * black frame and an accent bar; `thin`: a circle with thin lines round it; `thick`: a circle
   * in a thick ring of the accent colour on a hard shadow; `reticle`: a square in brackets with a
   * ring of ticks round the letter; `diamond`: the picture in a square turned on its corner, with
   * a light outline.
   */
  readonly kind: 'ring' | 'square' | 'thin' | 'thick' | 'reticle' | 'diamond';
  readonly ring: number;
}

/** The row of the player's best scores that stands for this play. */
export interface TopPlayTokens {
  /**
   * `tint`: a tint of the accent under the row and a bar at its left; `block`: every row a block,
   * this one in the text colour; `dash`: a short accent line before the row; `brackets`: corner
   * brackets round the row; `slanted`: slanted
   * blocks, this one in the accent; `paper`: this row alone on a plate of paper with the second
   * ink beside it (`ResultsCardPaper.row`; needs the look's paper tokens); `cut`: this row alone on a
   * raised plate with two cut corners and an outline.
   */
  readonly kind: 'tint' | 'block' | 'dash' | 'brackets' | 'slanted' | 'paper' | 'cut';
  readonly bar: number;
}

/** The colours the skills are drawn in on the results' difficulty chart. */
export interface SkillTokens {
  /** Colour expressions, or `accent` / `text` / `muted` for the card's own. */
  readonly aim: string;
  readonly speed: string;
  readonly reading: string;
  readonly flashlight: string;
}

/** A heading of a list or a figure ("Top plays", "This map") on a raised plate with two cut corners. */
export interface CaptionPlateTokens {
  /** How far the corners are cut, how much plate there is either side of the text, and the plate's and text's colours. */
  readonly cut: number;
  readonly side: number;
  readonly fill: string;
  readonly ink: string;
}

/** The star rating on a chip in its colour with two cut corners (`cut` px) and a diamond before the number. */
export interface StarChipTokens {
  readonly cut: number;
}

/** What the difficulty chart's frame and key are placed by: the plate in each layout and the parts on it. */
export type ChartLook = Pick<ResultsCardPaper['chart'], 'scores' | 'graph' | 'title' | 'key'>;

/** The difficulty chart in a frame with two cut corners (`cut` px) and an outline, its title and key at the top. */
export interface ChartFrameTokens extends ChartLook {
  readonly cut: number;
}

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
  /** The look's own plates for headings, star rating and difficulty chart; the others leave these out. */
  readonly captionPlate?: CaptionPlateTokens;
  readonly starChip?: StarChipTokens;
  readonly chartFrame?: ChartFrameTokens;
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

const PLATE_BANNER = { kind: 'plate', rule: 0, cut: 0, tint: 'alpha(#000000, 0.42)' } as const;

/** Arc: the information laid out as a banner over a panel, in the colours of the theme. */
export const ARC_CARD_TOKENS: CardTokens = {
  id: 'arc',
  name: 'Arc',
  description: 'A banner over a panel of figures and charts, in the colours of the theme.',
  theme: ARC_THEME,
  fitSpacing: 0.08,
  background: CARD_BACKGROUND,
  radiusCap: 14,
  textShadow: { x: 0, y: 2, alpha: 0.55 },
  rule: RULE_COLOUR,
  banner: { kind: 'plate', rule: 5, cut: 0, tint: 'alpha(theme.surfaceSolid, 0.58)' },
  panel: { kind: 'plate', cut: 0 },
  avatar: { kind: 'rounded', radiusCap: 12, drop: 3 },
  label: { kind: 'slanted', slant: 0.35, bigShadow: 0, country: 'surface' },
  mod: { kind: 'chip', radiusCap: 6 },
  facts: { kind: 'rules', extra: 0 },
  bars: { kind: 'fill', height: 42, radiusCap: 7, labelWidth: 64, inks: null },
  curve: {
    kind: 'area',
    lineWidth: 3,
    fill: 0.16,
    bins: 0,
    shadow: 0,
    colour: 'accent',
    peak: 'white',
    dot: true,
  },
  judgements: { kind: 'slanted', slant: 16 },
  grade: { kind: 'ring', ring: 6 },
  topPlay: { kind: 'tint', bar: 6 },
  skills: { aim: '#7ee07a', speed: 'accent', reading: '#ff6b6b', flashlight: '#e8c23a' },
  sizes: { name: 76, rank: 100 },
  displayItalic: false,
  captions: false,
  weights: { display: null, numbers: null },
  figures: { digit: 0.6, average: 0.6, comma: 0.27 },
  nameGlyph: 0.55,
  ascents: { display: 1.02, body: 1 },
};

/** Block: square black blocks, a heavy frame round the picture and the grade. */
const BLOCK_CARD_TOKENS: CardTokens = {
  id: 'block',
  name: 'Block',
  description: 'Square blocks in black and yellow, with heavy frames.',
  theme: BLOCK_THEME,
  fitSpacing: 0.12,
  background: FLAT_BACKGROUND,
  radiusCap: 0,
  textShadow: null,
  rule: RULE_COLOUR,
  banner: PLATE_BANNER,
  panel: { kind: 'plate', cut: 0 },
  avatar: { kind: 'framed', radiusCap: 0, drop: 0 },
  label: { kind: 'square', slant: 0, bigShadow: 0, country: 'paper' },
  mod: { kind: 'chip', radiusCap: 0 },
  facts: { kind: 'square', extra: 0 },
  bars: {
    kind: 'block',
    height: 44,
    radiusCap: 0,
    labelWidth: 60,
    inks: {
      label: 'mix(theme.surfaceSolid, theme.text, 0.1)',
      name: null,
      track: '#000000',
      fill: 'theme.text',
      base: ACCENT,
      detail: 'theme.surfaceSolid',
      figureBlock: ACCENT,
      figure: null,
    },
  },
  curve: {
    kind: 'columns',
    lineWidth: 0,
    fill: 1,
    bins: 96,
    shadow: 0,
    colour: 'text',
    peak: 'accent',
    dot: false,
  },
  judgements: { kind: 'tile', slant: 0 },
  grade: { kind: 'square', ring: 16 },
  topPlay: { kind: 'block', bar: 0 },
  skills: { aim: 'text', speed: 'muted', reading: 'accent', flashlight: '#e8c23a' },
  sizes: { name: 76, rank: 100 },
  displayItalic: false,
  captions: true,
  weights: { display: 800, numbers: 800 },
  figures: { digit: 0.59, average: 0.54, comma: 0.29 },
  nameGlyph: 0.48,
  ascents: { display: 0.91, body: 0.94 },
};

/** Hairline: no plates, thin lines and a serif italic for names. */
const HAIRLINE_CARD_TOKENS: CardTokens = {
  id: 'hairline',
  name: 'Hairline',
  description: 'Figures and thin lines straight on the background, in serif italic and light type.',
  theme: HAIRLINE_THEME,
  fitSpacing: 0.2,
  background: FLAT_BACKGROUND,
  radiusCap: 0,
  textShadow: null,
  rule: RULE_COLOUR,
  banner: { kind: 'lines', rule: 1, cut: 0, tint: 'alpha(#000000, 0.3)' },
  panel: { kind: 'lines', cut: 0 },
  avatar: { kind: 'rounded', radiusCap: 0, drop: 0 },
  label: { kind: 'outline', slant: 0, bigShadow: 0, country: 'surface' },
  mod: { kind: 'outline', radiusCap: 0 },
  facts: { kind: 'rules', extra: 6 },
  bars: { kind: 'thin', height: 40, radiusCap: 0, labelWidth: 0, inks: null },
  curve: {
    kind: 'line',
    lineWidth: 1.5,
    fill: 0,
    bins: 0,
    shadow: 0,
    colour: 'accent',
    peak: 'accent',
    dot: true,
  },
  judgements: { kind: 'rules', slant: 0 },
  grade: { kind: 'thin', ring: 18 },
  topPlay: { kind: 'dash', bar: 0 },
  skills: { aim: 'accent', speed: 'text', reading: 'muted', flashlight: '#e8c23a' },
  sizes: { name: 84, rank: 112 },
  displayItalic: true,
  captions: true,
  weights: { display: 400, numbers: 300 },
  figures: { digit: 0.66, average: 0.54, comma: 0.27 },
  nameGlyph: 0.48,
  ascents: { display: 0.92, body: 1 },
};

/** Arcade: slanted plates on hard shadows, thick rings and a lime accent. */
const ARCADE_CARD_TOKENS: CardTokens = {
  id: 'arcade',
  name: 'Arcade',
  description: 'Slanted plates on hard shadows, with thick rings and a lime accent.',
  theme: ARCADE_THEME,
  fitSpacing: 0.04,
  background: FLAT_BACKGROUND,
  radiusCap: 0,
  textShadow: { x: 3, y: 3, alpha: 1 },
  rule: RULE_COLOUR,
  banner: { kind: 'cut', rule: 8, cut: 32, tint: 'alpha(#000000, 0.5)' },
  panel: { kind: 'cut', cut: 32 },
  avatar: { kind: 'ring', radiusCap: 0, drop: 4 },
  label: { kind: 'slanted', slant: 0.4, bigShadow: 5, country: 'surface' },
  mod: { kind: 'slanted', radiusCap: 0 },
  facts: { kind: 'slash', extra: 0 },
  bars: { kind: 'chips', height: 44, radiusCap: 0, labelWidth: 64, inks: null },
  curve: {
    kind: 'columns',
    lineWidth: 0,
    fill: 1,
    bins: 64,
    shadow: 3,
    colour: 'accent',
    peak: 'white',
    dot: false,
  },
  judgements: { kind: 'shadowed', slant: 14 },
  grade: { kind: 'thick', ring: 18 },
  topPlay: { kind: 'slanted', bar: 0 },
  skills: { aim: '#ffffff', speed: 'accent', reading: '#ff3d3d', flashlight: '#e8c23a' },
  sizes: { name: 76, rank: 100 },
  displayItalic: false,
  captions: true,
  weights: { display: null, numbers: null },
  figures: { digit: 0.6, average: 0.6, comma: 0.27 },
  nameGlyph: 0.56,
  ascents: { display: 1.02, body: 1 },
};

const RISO_CARD_PAPER: CardPaper = {
  ppTrail: { size: 26, gap: 14 },
  secondInk: RISO_INKS.secondInk,
  picture: RISO_INKS.picture,
  shadow: { x: 4, y: 4, blur: 0, colour: RISO_INKS.secondInk },
  bannerTint: 'alpha(#0f2236, 0.74)',
  columns: { off: 3 },
  player: {
    frame: { reach: 10, ink: { x: 6, y: -4 } },
    avatar: { frame: 8, off: 8 },
    panelShadow: { off: 8 },
    panelGap: 14,
  },
  beatmap: {
    frame: { reach: 10, ink: { x: -4, y: -4 } },
    thumb: { frame: 6 },
    bars: {
      off: 4,
      inks: {
        label: RISO_INKS.secondInk,
        name: 'theme.surfaceSolid',
        track: 'theme.surfaceSolid',
        fill: ACCENT,
        base: 'theme.text',
        detail: 'theme.text',
        figureBlock: RISO_INKS.secondInk,
        figure: 'theme.surfaceSolid',
      },
    },
    panel: { off: 8 },
    stars: { fill: 'theme.accent', ink: 'theme.text' },
  },
  results: {
    stars: { off: 4 },
    meters: { off: 3, radius: 0, track: 'theme.surfaceSolid' },
    avatar: { frame: 8, off: 6 },
    tag: { side: 10, height: 30, off: 3 },
    chart: {
      off: 4,
      scores: { x: 70, y: 320, width: 344, height: 202, titleY: 332, keyY: 330, chartY: 358 },
      graph: {
        x: 70,
        y: 366,
        width: 700,
        height: 'play.failedAt != null ? 356 : 316',
        titleY: 380,
        keyY: 378,
        chartY: 'play.failedAt != null ? 446 : 406',
      },
      title: { size: 12, weight: 800 },
      key: {
        gap: 10,
        swatch: { width: 10, height: 8, y: 6, radius: 0 },
        name: { size: 11, weight: 800, y: 3, colour: 'theme.text' },
      },
    },
    list: { x: -16, y: 36, width: 400, height: 472, off: 4 },
    row: { off: 3, fill: 'theme.accent', live: 'theme.text', grade: RISO_INKS.secondInk },
    rowMods: { gap: 8, padding: [3, 0], height: 20 },
    counts: { off: 4, namePadding: 5 },
    grade: { off: 10 },
    chips: { off: 3 },
    scoreTag: { off: 3 },
    ppLabel: { off: 4 },
  },
};

/**
 * Riso: paper plates with a second ink slipped beside them, over a blurred picture. The shapes
 * are Block's (square, columns, tiles), drawn on paper where the look has paper tokens.
 */
const RISO_CARD_TOKENS: CardTokens = {
  ...BLOCK_CARD_TOKENS,
  id: 'riso',
  name: 'Riso',
  description: 'Paper plates, black ink and a pink print with a blue one slipped beside it.',
  theme: RISO_THEME,
  fitSpacing: 0.14,
  background: { blur: 28, dim: 0.72, colour: '#0c0a16' },
  // The figures are Nunito (as Arc's are), the names too.
  figures: { digit: 0.6, average: 0.6, comma: 0.27 },
  nameGlyph: 0.55,
  ascents: { display: 1.02, body: 1 },
  curve: { ...BLOCK_CARD_TOKENS.curve, colour: 'accent' },
  topPlay: { kind: 'paper', bar: 0 },
  skills: {
    aim: 'accent',
    speed: RISO_INKS.secondInk,
    reading: 'text',
    flashlight: BLOCK_CARD_TOKENS.skills.flashlight,
  },
  paper: RISO_CARD_PAPER,
};

const VISOR_BRACKET: CardBracket = {
  banner: { reach: 12, arm: 30, stroke: 3 },
  avatar: { reach: 12, arm: 28, stroke: 3 },
  label: { arm: 8, stroke: 2, pad: 12, size: 22, weight: 600 },
  scoreTag: { arm: 8, stroke: 2, pad: [4, 10, 4, 10], content: 31 },
  bigLabel: { arm: 12, stroke: 2, pad: [8, 22, 8, 22], content: 63 },
  caption: { arm: 8, stroke: 2, pad: [4, 10, 4, 10] },
  panel: { arm: 24, stroke: 3 },
  steps: { width: 2 },
  dots: { side: 6 },
  rule: 'alpha(theme.accent, 0.16)',
  picture: { reach: 6, arm: 16, stroke: 2 },
  thumb: { reach: 8, arm: 18, stroke: 2 },
  chips: {
    results: {
      arm: 10,
      stroke: 2,
      pad: [6, 16, 6, 16],
      content: 46,
      size: 38,
      mix: 0.55,
      own: { fill: '#3f3cb8', ink: '#ffd966' },
    },
    beatmap: { arm: 14, stroke: 3, pad: [6, 20, 6, 20], content: 70, size: 54, mix: 0.55 },
  },
  ticks: {
    count: 10,
    width: 146,
    tick: { pitch: 15, width: 11, height: 6 },
    drop: 2,
    unlit: 0.22,
  },
  thinBars: { track: 'alpha(theme.accent, 0.16)', fill: 'theme.accent', y: 52, height: 4 },
  grade: {
    frame: { reach: 14, arm: 64, stroke: 3 },
    reticle: { radius: 232, ticks: 24, long: 26, short: 14 },
    letterSize: 330,
    letterWeight: 700,
    tag: { x: 20, y: 20, size: 14 },
  },
  counts: { arm: 8, stroke: 2, colour: 'alpha(theme.accent, 0.85)', x: 14 },
  dark: '#03120f',
};

/** Visor: figures and corner brackets straight on the background, in a monospaced face. */
const VISOR_CARD_TOKENS: CardTokens = {
  id: 'visor',
  name: 'Visor',
  description:
    'Figures in corner brackets, tick scales and a teal phosphor, straight on the background.',
  theme: VISOR_THEME,
  fitSpacing: 0.16,
  background: FLAT_BACKGROUND,
  radiusCap: 0,
  textShadow: null,
  rule: 'alpha(theme.accent, 0.16)',
  banner: { kind: 'frame', rule: 0, cut: 0, tint: 'alpha(#000000, 0.3)' },
  panel: { kind: 'corners', cut: 0 },
  avatar: { kind: 'bracket', radiusCap: 0, drop: 0 },
  label: { kind: 'bracket', slant: 0, bigShadow: 0, country: 'surface' },
  mod: { kind: 'bracket', radiusCap: 0, arm: 8, stroke: 2 },
  facts: { kind: 'dots', extra: 0 },
  bars: { kind: 'thin', height: 40, radiusCap: 0, labelWidth: 0, inks: null },
  curve: {
    kind: 'line',
    lineWidth: 1.5,
    fill: 0,
    bins: 0,
    shadow: 0,
    colour: 'accent',
    peak: 'accent',
    dot: true,
    plays: 'steps',
  },
  judgements: { kind: 'brackets', slant: 0 },
  grade: { kind: 'reticle', ring: 18 },
  topPlay: { kind: 'brackets', bar: 0 },
  skills: { aim: 'accent', speed: 'text', reading: 'muted', flashlight: '#e8c23a' },
  sizes: { name: 72, rank: 100 },
  displayItalic: false,
  captions: true,
  weights: { display: null, numbers: null },
  flatWeights: { display: 700, numbers: 600, body: 500 },
  figures: { digit: 0.6, average: 0.6, comma: 0.6 },
  nameGlyph: 0.6,
  ascents: { display: 0.92, body: 1 },
  bracket: VISOR_BRACKET,
};

/** Facet: cut plates with a thin facet outline and a lilac accent. */
const FACET_CARD_TOKENS: CardTokens = {
  ...BLOCK_CARD_TOKENS,
  id: 'facet',
  name: 'Facet',
  description: 'Violet plates with two cut corners, a thin outline and shard bars.',
  theme: FACET_THEME,
  fitSpacing: 0.1,
  background: { blur: 32, dim: 0.82, colour: '#0d0918' },
  panel: { kind: 'outlined', cut: 26 },
  // The name has what the rank's widest digits and the country code leave of the row; at 76 a name
  // of ten letters does not fit whole in it beside a six-digit rank in the real font.
  sizes: { name: 72, rank: 100 },
  avatar: { kind: 'cut', radiusCap: 0, drop: 0 },
  bars: {
    ...BLOCK_CARD_TOKENS.bars,
    inks: { ...BLOCK_CARD_TOKENS.bars.inks!, track: CUT_COLOURS.raised },
  },
  curve: { ...BLOCK_CARD_TOKENS.curve, colour: 'accent', shard: 5 },
  skills: {
    aim: 'accent',
    speed: CUT_COLOURS.light,
    reading: CUT_COLOURS.light,
    flashlight: CUT_COLOURS.light,
  },
  label: { kind: 'cut', slant: 0, bigShadow: 0, country: 'surface' },
  plainFooter: true,
  fcBelow: 5,
  captionPlate: { cut: 8, side: 12, fill: CUT_COLOURS.raised, ink: CUT_COLOURS.light },
  starChip: { cut: 10 },
  chartFrame: {
    cut: 12,
    scores: { x: 70, y: 320, width: 344, height: 202, titleY: 334, keyY: 332, chartY: 362 },
    graph: {
      x: 70,
      y: 366,
      width: 700,
      height: 'play.failedAt != null ? 356 : 316',
      titleY: 382,
      keyY: 380,
      chartY: 'play.failedAt != null ? 446 : 410',
    },
    title: { size: 13, weight: 700 },
    key: {
      gap: 12,
      swatch: { width: 8, height: 8, y: 6, radius: 0, diamond: true },
      name: { size: 13, weight: 600, y: 3, colour: 'theme.muted' },
    },
  },
  judgements: { kind: 'cut', slant: 0 },
  grade: { kind: 'diamond', ring: 16 },
  topPlay: { kind: 'cut', bar: 0 },
  // The figures and names are Outfit 800, the counts 900.
  figures: { digit: 0.68, average: 0.57, comma: 0.29 },
  nameGlyph: 0.56,
  ascents: { display: 1, body: 1 },
};

/** The looks of the cards, in the order their packs are listed. */
export const CARD_LOOKS: readonly CardTokens[] = [
  ARC_CARD_TOKENS,
  BLOCK_CARD_TOKENS,
  HAIRLINE_CARD_TOKENS,
  ARCADE_CARD_TOKENS,
  RISO_CARD_TOKENS,
  VISOR_CARD_TOKENS,
  FACET_CARD_TOKENS,
];
