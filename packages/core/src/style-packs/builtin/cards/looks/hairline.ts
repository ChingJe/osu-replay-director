import { HAIRLINE_EXITS } from '../exits/looks/hairline.ts';
import { HAIRLINE_THEME } from '../../../../theme/theme.ts';
import { RULE_COLOUR } from '../expr.ts';
import type { CardTokens } from '../token-types.ts';
import { FLAT_BACKGROUND, PLAIN_CHART, PLAIN_INKS, PLAIN_RESULTS } from './plain.ts';

/** Hairline: no plates, thin lines and a serif italic for names. */
export const HAIRLINE_CARD_TOKENS: CardTokens = {
  id: 'hairline',
  name: 'Hairline',
  description: 'Figures and thin lines straight on the background, in serif italic and light type.',
  theme: HAIRLINE_THEME,
  exits: HAIRLINE_EXITS,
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
  paper: { kind: 'none' },
  starChip: { kind: 'text' },
  bracket: { kind: 'none' },
};
