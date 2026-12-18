import { figureWidths } from '../../../../theme/font-measures.ts';
import { FACET_THEME } from '../../../../theme/theme.ts';
import { CUT_COLOURS } from '../../cut-draw.ts';
import type { CardTokens } from '../token-types.ts';
import { BLOCK_BARS, BLOCK_CARD_TOKENS } from './block.ts';
import { PLAIN_INKS } from './plain.ts';

/**
 * Facet's figures were measured in Outfit 900, a little wider than the 800 it draws them in; Facet
 * keeps those widths so its cards don't change.
 */
const FACET_FIGURES = figureWidths({ font: 'outfit', weight: 900, italic: false });

/** Facet: cut plates with a thin facet outline and a lilac accent. */
export const FACET_CARD_TOKENS: CardTokens = {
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
  starChip: { kind: 'cut', cut: 10 },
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
  figures: { kind: 'own', widths: FACET_FIGURES },
};
