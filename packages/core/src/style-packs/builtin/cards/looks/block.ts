import { BLOCK_EXITS } from '../exits/looks/block.ts';
import { BLOCK_THEME } from '../../../../theme/theme.ts';
import { ACCENT, RULE_COLOUR } from '../expr.ts';
import type { BarTokens, CardTokens } from '../token-types.ts';
import { FLAT_BACKGROUND, PLAIN_CHART, PLAIN_INKS, PLAIN_RESULTS, PLATE_BANNER } from './plain.ts';

/** Block's bars, which the looks built on its shapes start from. */
export const BLOCK_BARS = {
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
export const BLOCK_CARD_TOKENS: CardTokens = {
  id: 'block',
  name: 'Block',
  description: 'Square blocks in black and yellow, with heavy frames.',
  theme: BLOCK_THEME,
  exits: BLOCK_EXITS,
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
  paper: { kind: 'none' },
  starChip: { kind: 'text' },
  bracket: { kind: 'none' },
};
