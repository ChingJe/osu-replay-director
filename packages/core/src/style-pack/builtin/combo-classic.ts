import type { StylePackManifest } from '../types.ts';

const SHADOW = { y: 2, blur: 6, colour: 'alpha(#000000, 0.7)' };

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
  root: [
    {
      type: 'text',
      id: 'label',
      text: 'COMBO',
      x: 0,
      // Centred on 9, less the half of the shadow's 2 px that the line is taller by.
      y: 8,
      valign: 'middle',
      font: 'inter',
      size: 13,
      weight: 700,
      letterSpacing: '0.14em',
      colour: 'theme.accent',
      shadow: SHADOW,
    },
    {
      // The number and its `x` share a baseline 75.25 px down: the number is 64 px high and the
      // `x` 36 px, each placed by the top of its line.
      type: 'group',
      id: 'number',
      layout: { direction: 'row', gap: 0 },
      font: 'inter',
      weight: 700,
      colour: '#ffffff',
      children: [
        {
          type: 'text',
          id: 'value',
          text: '{combo}',
          y: 13.25,
          size: 64,
          tabular: true,
          shadow: SHADOW,
        },
        {
          type: 'text',
          id: 'suffix',
          text: 'x',
          y: 40.375,
          size: 36,
          opacity: 0.9,
          shadow: SHADOW,
        },
      ],
    },
  ],
};
