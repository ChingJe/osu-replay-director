import { ARCADE_THEME } from '../../../../theme/theme.ts';
import { RULE_COLOUR } from '../expr.ts';
import type { CardTokens } from '../token-types.ts';
import { FLAT_BACKGROUND, PLAIN_CHART, PLAIN_INKS, PLAIN_RESULTS } from './plain.ts';

/**
 * The average letter of Arcade's names, measured as the face's are (`theme/font-measures.ts`) but
 * at 0.56 of the size where Arc's, in the same face (Nunito 900), came out at 0.55.
 */
const ARCADE_NAME_GLYPH = 0.56;

/** Arcade: slanted plates on hard shadows, thick rings and a lime accent. */
export const ARCADE_CARD_TOKENS: CardTokens = {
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
  figures: { kind: 'face' },
  nameGlyph: { kind: 'own', share: ARCADE_NAME_GLYPH },
  paper: { kind: 'none' },
  starChip: { kind: 'text' },
  bracket: { kind: 'none' },
};
