import type { StylePackManifest } from '../types.ts';
import { WIDGET_TEXT_SHADOW } from './shared.ts';

/** A `COMBO` label in the accent over the combo number and a smaller `x` after it. */
export const COMBO_CLASSIC: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'builtin:combo.classic',
  type: 'combo',
  name: 'Classic',
  version: '1.0.0',
  author: 'osu-replay-director',
  license: 'MIT',
  description: 'The combo as a large number with a small label above it.',
  box: { width: 220, height: 86, resize: 'scale' },
  place: { x: 24, y: 970 },
  vars: {
    digits:
      '1 + (combo >= 10 ? 1 : 0) + (combo >= 100 ? 1 : 0) + (combo >= 1000 ? 1 : 0) + (combo >= 10000 ? 1 : 0) + (combo >= 100000 ? 1 : 0) + (combo >= 1000000 ? 1 : 0)',
  },
  root: [
    {
      type: 'text',
      id: 'label',
      text: 'COMBO',
      x: 0,
      // The old drawing centred this line on 9 counting its shadow's 2 px in its height, which
      // put it 1 px higher than its box says; the offset keeps the pixels.
      y: 8,
      valign: 'middle',
      font: 'inter',
      size: 13,
      weight: 700,
      letterSpacing: '0.14em',
      colour: 'theme.accent',
      shadow: WIDGET_TEXT_SHADOW,
    },
    {
      // The number and its `x` share a baseline 75.25 px down: the number is 64 px high and the
      // `x` 36 px, each placed by the top of its line.
      type: 'text',
      id: 'value',
      text: '{combo}',
      y: 13.25,
      font: 'inter',
      size: 64,
      weight: 700,
      colour: '#ffffff',
      shadow: WIDGET_TEXT_SHADOW,
    },
    {
      // The `x` follows the digits, each 0.64453125 of the size wide (Inter's digits are all as
      // wide at every weight), so that it does not move as the digits change.
      type: 'text',
      id: 'suffix',
      text: 'x',
      x: 'var(--digits) * 0.64453125 * 64',
      y: 40.375,
      font: 'inter',
      size: 36,
      weight: 700,
      colour: '#ffffff',
      opacity: 0.9,
      shadow: WIDGET_TEXT_SHADOW,
    },
  ],
};
