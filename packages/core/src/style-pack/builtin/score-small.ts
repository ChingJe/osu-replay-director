import { FREE_TEXT_SHADOW, FREE_TEXT_VARS, builtinManifest } from './shared.ts';

/** The score with thousands separators in the theme's numbers font, right-aligned, on no plate. */
export const SCORE_SMALL = builtinManifest({
  styleId: 'score.small',
  type: 'score',
  name: 'Small text',
  description: 'The score as plain text, without a plate.',
  box: { width: 220, height: 34 },
  place: { x: 1676, y: 22 },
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
  vars: FREE_TEXT_VARS,
  root: [
    {
      type: 'text',
      id: 'value',
      text: '{thousands(max(0, score))}',
      x: 'box.width - var(--grow)',
      y: 'box.height / 2 - var(--grow) / 2',
      align: 'right',
      valign: 'middle',
      font: 'theme.numbers',
      size: 'var(--size)',
      weight: 600,
      colour: 'theme.text',
      shadow: FREE_TEXT_SHADOW,
    },
  ],
});
