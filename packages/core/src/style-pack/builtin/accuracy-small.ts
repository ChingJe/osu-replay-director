import { FREE_TEXT_SHADOW, FREE_TEXT_VARS, builtinManifest, themeLabel } from './shared.ts';

/** The accuracy in the theme's numbers font, right-aligned, with a small `ACC` before it. */
export const ACCURACY_SMALL = builtinManifest({
  styleId: 'accuracy.small',
  type: 'accuracy',
  name: 'Small text',
  description: 'The accuracy as plain text with a small label, without a plate.',
  box: { width: 180, height: 30 },
  place: { x: 1716, y: 62 },
  params: [
    {
      key: 'size',
      kind: 'number',
      label: 'Text size',
      default: 24,
      min: 12,
      max: 64,
      step: 1,
      unit: 'px',
    },
  ],
  vars: FREE_TEXT_VARS,
  root: [
    {
      // A row that ends at the right edge less the shadow's distance. The label's gap to the
      // number is 8 px beside the distance the shadow adds to each of the two.
      type: 'group',
      id: 'line',
      width: 'box.width - var(--grow)',
      layout: { direction: 'row', align: 'end' },
      children: [
        {
          ...themeLabel({
            id: 'label',
            text: 'Acc',
            y: 'box.height / 2 + (var(--size) - 13) * 0.22 - var(--grow) / 2',
            size: 13,
          }),
          align: 'right',
          shadow: FREE_TEXT_SHADOW,
        },
        { type: 'group', id: 'gap', width: '8 + var(--grow)', children: [] },
        {
          type: 'text',
          id: 'value',
          text: '{accuracy.text}%',
          y: 'box.height / 2 - var(--grow) / 2',
          align: 'right',
          valign: 'middle',
          font: 'theme.numbers',
          size: 'var(--size)',
          weight: 600,
          colour: 'mix(theme.text, theme.muted, 0.5)',
          shadow: FREE_TEXT_SHADOW,
        },
      ],
    },
  ],
});
