import {
  FREE_TEXT_VARS,
  SHADOW_COLOUR_WITHOUT_GROW,
  SMALL_TEXT_BASELINE,
  STANDALONE_FIT_SPACING,
  TEXT_CENTRE_Y,
  builtinManifest,
  fitSpacingIn,
} from './shared.ts';

/** The combo with its `x` in the theme's numbers font, then a small `Combo` label beside it. */
export const COMBO_SMALL = builtinManifest({
  styleId: 'combo.small',
  type: 'combo',
  name: 'Small text',
  description: 'The combo as plain text with a small label, without a plate.',
  box: { width: 160, height: 34 },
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
  vars: { shadow: SHADOW_COLOUR_WITHOUT_GROW, grow: FREE_TEXT_VARS.grow },
  root: [
    {
      // A line wider than the box (a long combo in a big size) is drawn smaller as a whole, about
      // its left end and its middle, so that the label after the number stays inside.
      type: 'group',
      id: 'line',
      hug: true,
      origin: [0, '50%'],
      fitWidth: 'box.width',
      layout: { direction: 'row', gap: 8 },
      children: [
        {
          type: 'text',
          id: 'value',
          text: '{thousands(combo)}x',
          y: TEXT_CENTRE_Y,
          valign: 'middle',
          font: 'theme.numbers',
          size: 'var(--size)',
          weight: 600,
          colour: 'theme.text',
          shadow: { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' },
        },
        {
          // Both texts are centred on the box's middle; the smaller label sits a little lower so
          // that the two share a baseline.
          type: 'group',
          id: 'label',
          children: [
            {
              type: 'text',
              id: 'label-text',
              text: 'Combo',
              y: SMALL_TEXT_BASELINE,
              valign: 'middle',
              font: 'theme.body',
              size: 13,
              weight: 600,
              letterSpacing: 'theme.letterSpacing * 13',
              fitSpacing: fitSpacingIn(STANDALONE_FIT_SPACING),
              colour: 'theme.muted',
              uppercase: 'theme.uppercase',
              shadow: { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' },
            },
          ],
        },
      ],
    },
  ],
});
