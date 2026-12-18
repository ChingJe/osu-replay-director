/** The tokens of the built-in card looks (`token-types.ts` says what each token is), one per look. */

import { CUT_COLOURS } from '../cut-draw.ts';
import { RISO_INKS } from '../riso-inks.ts';
import { ACCENT, RULE_COLOUR } from './expr.ts';
import type { CardBracket } from './card-bracket-tokens.ts';
import type { CardPaper } from './card-paper-tokens.ts';
import type {
  BarTokens,
  CardBackground,
  CardInks,
  CardTokens,
  ChartTokens,
  ResultsTokens,
} from './token-types.ts';
import {
  ARC_THEME,
  ARCADE_THEME,
  BLOCK_THEME,
  HAIRLINE_THEME,
  FACET_THEME,
  RISO_THEME,
  VISOR_THEME,
} from '../../../theme/theme.ts';

/** The soft, dark background of cards on plates: the beatmap's picture, blurred and dimmed. */
const CARD_BACKGROUND: CardBackground = { blur: 28, dim: 0.7, colour: '#0c1220' };

/** The flat, dark background of the cards of the other looks: near black, blurred and very dark. */
const FLAT_BACKGROUND: CardBackground = { blur: 32, dim: 0.82, colour: '#0c0c0e' };

/** The colours of the pieces a look picks itself (`CardInks`), as most looks pick them. */
const PLAIN_INKS: CardInks = {
  scoreTag: { fill: 'theme.text', ink: 'theme.surfaceSolid' },
  gradeLetter: 'play.grade.colour',
  country: { fill: 'alpha(theme.surfaceSolid, 0.92)', ink: 'theme.text' },
  version: ACCENT,
  stars: { fill: 'beatmap.stars.colour', ink: 'beatmap.stars.textColour' },
};

/** The difficulty chart straight on the card, its title a muted caption, as most looks draw it. */
const PLAIN_CHART: ChartTokens = {
  kind: 'plain',
  scores: { titleY: 330, keyY: 536, chartY: 372 },
  graph: { titleY: 380, keyY: 384, chartY: 446 },
  title: { size: 20, weight: 700, colour: 'theme.muted' },
  key: {
    gap: 14,
    swatch: { width: 18, height: 10, y: 5, radius: 2 },
    name: { size: 17, weight: 700, colour: 'theme.muted' },
  },
};

/** The results' meters and the texts after the pp label, as most looks draw them. */
const PLAIN_RESULTS: ResultsTokens = {
  meters: { kind: 'tint', radius: 5, alpha: 0.22 },
  ppTrail: { size: 30, gap: 22 },
};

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
  panel: { kind: 'plate', cut: 0, gap: 0 },
  avatar: { kind: 'rounded', radiusCap: 12, drop: 3 },
  label: { kind: 'slanted', slant: 0.35, bigShadow: 0 },
  mod: { kind: 'chip', radiusCap: 6 },
  facts: { kind: 'rules', extra: 0 },
  bars: { kind: 'fill', height: 42, radiusCap: 7, labelWidth: 64 },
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
  inks: PLAIN_INKS,
  captionTag: { kind: 'text' },
  chart: PLAIN_CHART,
  results: PLAIN_RESULTS,
  sizes: { name: 76, rank: 100 },
  displayItalic: false,
  captions: false,
  weights: { display: null, numbers: null },
  figures: { digit: 0.6, average: 0.6, comma: 0.27 },
  nameGlyph: 0.55,
  ascents: { display: 1.02, body: 1 },
};

/** Block's bars, which the looks built on its shapes start from. */
const BLOCK_BARS = {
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
} satisfies BarTokens;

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
  panel: { kind: 'plate', cut: 0, gap: 0 },
  avatar: { kind: 'framed', radiusCap: 0, drop: 0 },
  label: { kind: 'square', slant: 0, bigShadow: 0 },
  mod: { kind: 'chip', radiusCap: 0 },
  facts: { kind: 'square', extra: 0 },
  bars: BLOCK_BARS,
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
  inks: { ...PLAIN_INKS, country: { fill: 'theme.text', ink: 'theme.surfaceSolid' } },
  captionTag: { kind: 'text' },
  chart: PLAIN_CHART,
  results: PLAIN_RESULTS,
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
  panel: { kind: 'lines', cut: 0, gap: 0 },
  avatar: { kind: 'rounded', radiusCap: 0, drop: 0 },
  label: { kind: 'outline', slant: 0, bigShadow: 0 },
  mod: { kind: 'outline', radiusCap: 0 },
  facts: { kind: 'rules', extra: 6 },
  bars: {
    kind: 'thin',
    height: 40,
    radiusCap: 0,
    labelWidth: 0,
    line: { track: RULE_COLOUR, fill: 'theme.text', y: 53, height: 3 },
  },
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
  inks: PLAIN_INKS,
  captionTag: { kind: 'text' },
  chart: PLAIN_CHART,
  results: PLAIN_RESULTS,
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
  panel: { kind: 'cut', cut: 32, gap: 0 },
  avatar: { kind: 'ring', radiusCap: 0, drop: 4 },
  label: { kind: 'slanted', slant: 0.4, bigShadow: 5 },
  mod: { kind: 'slanted', radiusCap: 0 },
  facts: { kind: 'slash', extra: 0 },
  bars: { kind: 'chips', height: 44, radiusCap: 0, labelWidth: 64 },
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
  inks: PLAIN_INKS,
  captionTag: { kind: 'text' },
  chart: PLAIN_CHART,
  results: PLAIN_RESULTS,
  sizes: { name: 76, rank: 100 },
  displayItalic: false,
  captions: true,
  weights: { display: null, numbers: null },
  figures: { digit: 0.6, average: 0.6, comma: 0.27 },
  nameGlyph: 0.56,
  ascents: { display: 1.02, body: 1 },
};

const RISO_CARD_PAPER: CardPaper = {
  secondInk: RISO_INKS.secondInk,
  picture: RISO_INKS.picture,
  shadow: { x: 4, y: 4, blur: 0, colour: RISO_INKS.secondInk },
  columns: { off: 3 },
  player: {
    frame: { reach: 10, ink: { x: 6, y: -4 } },
    avatar: { frame: 8, off: 8 },
    panelShadow: { off: 8 },
  },
  beatmap: {
    frame: { reach: 10, ink: { x: -4, y: -4 } },
    thumb: { frame: 6 },
    bars: { off: 4 },
    panel: { off: 8 },
  },
  results: {
    stars: { off: 4 },
    avatar: { frame: 8, off: 6 },
    list: { x: -16, y: 36, width: 400, height: 472, off: 4 },
    grade: { off: 10 },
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
  banner: { ...PLATE_BANNER, tint: 'alpha(#0f2236, 0.74)' },
  // The panel stands below the banner, so the foot of the banner's frame and its second ink show.
  panel: { kind: 'plate', cut: 0, gap: 14 },
  bars: {
    ...BLOCK_BARS,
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
  curve: { ...BLOCK_CARD_TOKENS.curve, colour: 'accent' },
  mod: { kind: 'paperChip', radiusCap: 0, secondInk: RISO_INKS.secondInk, off: 3 },
  judgements: {
    kind: 'paperTile',
    slant: 0,
    secondInk: RISO_INKS.secondInk,
    off: 4,
    nameInk: 'theme.text',
    namePadding: 5,
  },
  topPlay: {
    kind: 'paper',
    bar: 0,
    secondInk: RISO_INKS.secondInk,
    row: { off: 3, fill: 'theme.accent', live: 'theme.text', grade: RISO_INKS.secondInk },
    mods: { gap: 8, padding: [3, 0], height: 20 },
  },
  skills: {
    aim: 'accent',
    speed: RISO_INKS.secondInk,
    reading: 'text',
    flashlight: BLOCK_CARD_TOKENS.skills.flashlight,
  },
  inks: {
    scoreTag: { fill: 'theme.accent', ink: 'theme.text' },
    gradeLetter: 'theme.accent',
    country: { fill: RISO_INKS.secondInk, ink: RISO_INKS.picture.ink },
    version: RISO_INKS.secondInk,
    stars: { fill: 'theme.accent', ink: 'theme.text' },
  },
  captionTag: { kind: 'paper', side: 10, height: 30, off: 3, secondInk: RISO_INKS.secondInk },
  results: {
    meters: {
      kind: 'paper',
      radius: 0,
      track: 'theme.surfaceSolid',
      off: 3,
      secondInk: RISO_INKS.secondInk,
    },
    ppTrail: { size: 26, gap: 14 },
  },
  chart: {
    kind: 'paper',
    off: 4,
    secondInk: RISO_INKS.secondInk,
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
    title: { size: 12, weight: 800, colour: 'theme.text' },
    key: {
      gap: 10,
      swatch: { width: 10, height: 8, y: 6, radius: 0 },
      name: { size: 11, weight: 800, y: 3, colour: 'theme.text' },
    },
  },
  paper: RISO_CARD_PAPER,
};

/** The pieces Visor alone draws in brackets; its dark is the theme's surface. */
const VISOR_BRACKET: CardBracket = {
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
      dark: '#03120f',
      own: { fill: '#3f3cb8', ink: '#ffd966' },
    },
    beatmap: {
      arm: 14,
      stroke: 3,
      pad: [6, 20, 6, 20],
      content: 70,
      size: 54,
      mix: 0.55,
      dark: '#03120f',
    },
  },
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
  banner: {
    kind: 'frame',
    rule: 0,
    cut: 0,
    tint: 'alpha(#000000, 0.3)',
    frame: { reach: 12, arm: 30, stroke: 3 },
  },
  panel: { kind: 'corners', cut: 0, gap: 0, corners: { arm: 24, stroke: 3 } },
  avatar: { kind: 'bracket', radiusCap: 0, drop: 0, frame: { reach: 12, arm: 28, stroke: 3 } },
  label: {
    kind: 'bracket',
    slant: 0,
    bigShadow: 0,
    small: { arm: 8, stroke: 2, pad: 12, size: 22, weight: 600 },
    scoreTag: { arm: 8, stroke: 2, pad: [4, 10, 4, 10], content: 31 },
    bigLabel: { arm: 12, stroke: 2, pad: [8, 22, 8, 22], content: 63 },
  },
  mod: { kind: 'bracket', radiusCap: 0, arm: 8, stroke: 2 },
  facts: { kind: 'dots', extra: 0, side: 6 },
  bars: {
    kind: 'thin',
    height: 40,
    radiusCap: 0,
    labelWidth: 0,
    line: { track: 'alpha(theme.accent, 0.16)', fill: 'theme.accent', y: 52, height: 4 },
  },
  curve: {
    kind: 'line',
    lineWidth: 1.5,
    fill: 0,
    bins: 0,
    shadow: 0,
    colour: 'accent',
    peak: 'accent',
    dot: true,
    plays: { kind: 'steps', width: 2 },
  },
  judgements: {
    kind: 'brackets',
    slant: 0,
    counts: { arm: 8, stroke: 2, colour: 'alpha(theme.accent, 0.85)', x: 14 },
  },
  grade: {
    kind: 'reticle',
    ring: 18,
    frame: { reach: 14, arm: 64, stroke: 3 },
    reticle: { radius: 232, ticks: 24, long: 26, short: 14 },
    letterSize: 330,
    letterWeight: 700,
    tag: { x: 20, y: 20, size: 14 },
  },
  topPlay: { kind: 'brackets', bar: 0 },
  skills: { aim: 'accent', speed: 'text', reading: 'muted', flashlight: '#e8c23a' },
  inks: PLAIN_INKS,
  captionTag: { kind: 'bracket', tag: { arm: 8, stroke: 2, pad: [4, 10, 4, 10] } },
  chart: PLAIN_CHART,
  results: {
    ...PLAIN_RESULTS,
    meters: {
      kind: 'ticks',
      count: 10,
      width: 146,
      tick: { pitch: 15, width: 11, height: 6 },
      drop: 2,
      unlit: 0.22,
    },
  },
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
  panel: { kind: 'outlined', cut: 26, gap: 0 },
  // The name has what the rank's widest digits and the country code leave of the row; at 76 a name
  // of ten letters does not fit whole in it beside a six-digit rank in the real font.
  sizes: { name: 72, rank: 100 },
  avatar: { kind: 'cut', radiusCap: 0, drop: 0 },
  bars: { ...BLOCK_BARS, inks: { ...BLOCK_BARS.inks, track: CUT_COLOURS.raised } },
  curve: { ...BLOCK_CARD_TOKENS.curve, colour: 'accent', shard: 5 },
  skills: {
    aim: 'accent',
    speed: CUT_COLOURS.light,
    reading: CUT_COLOURS.light,
    flashlight: CUT_COLOURS.light,
  },
  inks: PLAIN_INKS,
  captionTag: { kind: 'plate', cut: 8, side: 12, fill: CUT_COLOURS.raised, ink: CUT_COLOURS.light },
  label: { kind: 'cut', slant: 0, bigShadow: 0 },
  plainFooter: true,
  fcBelow: 5,
  starChip: { cut: 10 },
  chart: {
    kind: 'frame',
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
    title: { size: 13, weight: 700, colour: 'theme.text' },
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
