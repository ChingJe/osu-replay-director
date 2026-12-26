import { ARC_EXITS } from '../exits/looks/arc.ts';
import { ARC_THEME } from '../../../../theme/theme.ts';
import { RULE_COLOUR } from '../expr.ts';
import type { CardBackground, CardTokens } from '../token-types.ts';
import { PLAIN_CHART, PLAIN_INKS, PLAIN_RESULTS } from './plain.ts';

/** The soft, dark background of cards on plates: the beatmap's picture, blurred and dimmed. */
const CARD_BACKGROUND: CardBackground = { blur: 28, dim: 0.7, colour: '#0c1220' };

/** Arc: the information laid out as a banner over a panel, in the colours of the theme. */
export const ARC_CARD_TOKENS: CardTokens = {
  id: 'arc',
  name: 'Arc',
  description: 'A banner over a panel of figures and charts, in the colours of the theme.',
  theme: ARC_THEME,
  fitSpacing: 0.08,
  background: CARD_BACKGROUND,
  exits: ARC_EXITS,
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
  paper: { kind: 'none' },
  starChip: { kind: 'text' },
  bracket: { kind: 'none' },
};
