import { VISOR_EXITS } from '../exits/looks/visor.ts';
import { VISOR_THEME } from '../../../../theme/theme.ts';
import { VISOR_INKS } from '../../visor-inks.ts';
import type { CardBracket } from '../card-bracket-tokens.ts';
import type { CardTokens } from '../token-types.ts';
import { FLAT_BACKGROUND, PLAIN_CHART, PLAIN_INKS, PLAIN_RESULTS } from './plain.ts';

/** The pieces Visor alone draws in brackets; its dark is the theme's surface. */
const VISOR_BRACKET: CardBracket = {
  kind: 'bracket',
  picture: { reach: 6, arm: 16, stroke: 2 },
  thumb: { reach: 8, arm: 18, stroke: 2 },
  chips: {
    results: {
      kind: 'own',
      arm: 10,
      stroke: 2,
      pad: [6, 16, 6, 16],
      content: 46,
      size: 38,
      fill: '#3f3cb8',
      ink: '#ffd966',
    },
    beatmap: {
      kind: 'mix',
      arm: 14,
      stroke: 3,
      pad: [6, 20, 6, 20],
      content: 70,
      size: 54,
      mix: 0.55,
      dark: VISOR_INKS.edge,
    },
  },
};

/** Visor: figures and corner brackets straight on the background, in a monospaced face. */
export const VISOR_CARD_TOKENS: CardTokens = {
  id: 'visor',
  name: 'Visor',
  description:
    'Figures in corner brackets, tick scales and a teal phosphor, straight on the background.',
  theme: VISOR_THEME,
  exits: VISOR_EXITS,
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
  paper: { kind: 'none' },
  starChip: { kind: 'text' },
  bracket: VISOR_BRACKET,
};
