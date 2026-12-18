import { figureWidths } from '../../../../theme/font-measures.ts';
import { RISO_THEME } from '../../../../theme/theme.ts';
import { RISO_INKS } from '../../riso-inks.ts';
import type { CardPaper } from '../card-paper-tokens.ts';
import { ACCENT } from '../expr.ts';
import type { CardTokens } from '../token-types.ts';
import { BLOCK_BARS, BLOCK_CARD_TOKENS } from './block.ts';
import { PLATE_BANNER } from './plain.ts';

const RISO_CARD_PAPER: CardPaper = {
  kind: 'paper',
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
 * Riso's figures were measured in Nunito 900, whose comma is a little wider than the 800 it draws
 * them in; Riso keeps those widths so its cards don't change.
 */
const RISO_FIGURES = figureWidths({ font: 'nunito', weight: 900, italic: false });

/**
 * Riso: paper plates with a second ink slipped beside them, over a blurred picture. The shapes
 * are Block's (square, columns, tiles), drawn on paper where the look has paper tokens.
 */
export const RISO_CARD_TOKENS: CardTokens = {
  ...BLOCK_CARD_TOKENS,
  id: 'riso',
  name: 'Riso',
  description: 'Paper plates, black ink and a pink print with a blue one slipped beside it.',
  theme: RISO_THEME,
  fitSpacing: 0.14,
  background: { blur: 28, dim: 0.72, colour: '#0c0a16' },
  figures: { kind: 'own', widths: RISO_FIGURES },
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
