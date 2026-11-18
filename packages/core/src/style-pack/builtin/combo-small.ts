import type { StylePackManifest } from '../types.ts';

/** The combo with its `x` in the theme's numbers font, then a small `Combo` label beside it. */
export const COMBO_SMALL: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'builtin:combo.small',
  type: 'combo',
  name: 'Small text',
  version: '1.0.0',
  author: 'osu-replay-director',
  license: 'MIT',
  description: 'The combo as plain text with a small label, without a plate.',
  box: { width: 160, height: 34, resize: 'scale' },
  place: { x: 28, y: 1020 },
  params: [
    {
      key: 'size',
      kind: 'number',
      label: 'Text size',
      default: 30,
      min: 12,
      max: 64,
      step: 1,
      unit: 'px',
    },
  ],
  vars: {
    shadow: 'alpha(#000000, min(1, theme.shadow * 2))',
    // The shadow's distance: 1 px under the theme's shadow, none without one. The old drawing
    // counted it in the height and width of its texts, which the offsets below keep.
    grow: 'theme.shadow > 0 ? 1 : 0',
  },
  root: [
    {
      type: 'group',
      id: 'line',
      layout: { direction: 'row', gap: 8 },
      children: [
        {
          type: 'text',
          id: 'value',
          text: '{combo}x',
          y: 'box.height / 2 - var(--grow) / 2',
          valign: 'middle',
          font: 'theme.numbers',
          size: 'var(--size)',
          weight: 600,
          colour: 'theme.text',
          shadow: { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' },
        },
        {
          // Both texts are centred on the box's middle; the smaller label sits a little lower so
          // that the two share a baseline, and a little right of the number's shadow.
          type: 'group',
          id: 'label',
          children: [
            {
              type: 'text',
              id: 'label-text',
              text: 'Combo',
              x: 'var(--grow)',
              y: 'box.height / 2 + (var(--size) - 13) * 0.22 - var(--grow) / 2',
              valign: 'middle',
              font: 'theme.body',
              size: 13,
              weight: 600,
              letterSpacing: 'theme.letterSpacing * 13',
              colour: 'theme.muted',
              uppercase: 'theme.uppercase',
              shadow: { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' },
            },
          ],
        },
      ],
    },
  ],
};
