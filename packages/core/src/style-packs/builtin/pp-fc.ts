import {
  PP_TEXT,
  READY,
  SECONDARY_TEXT,
  builtinManifest,
  plateNodes,
  themeLabel,
} from './shared.ts';

/**
 * The pp so far at a large size on the theme's plate, and below it the pp the play would have as
 * a full combo from here on (`pp.fcNow`: it falls with each 100 and 50, never with a miss).
 */
export const PP_FC = builtinManifest({
  styleId: 'pp.fc',
  type: 'pp',
  name: 'Number + FC',
  description:
    'The pp so far, with the pp the play would have as a full combo below it; that figure falls with each 100 and 50.',
  box: { width: 220, height: 72 },
  place: { x: 1680, y: 130 },
  params: [
    {
      key: 'size',
      kind: 'number',
      label: 'Text size',
      default: 34,
      min: 12,
      max: 96,
      step: 1,
      unit: 'px',
    },
    { key: 'fcLabel', kind: 'text', label: 'FC label', default: 'if FC', maxLength: 24 },
  ],
  root: [
    {
      type: 'group',
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children: [
        ...plateNodes(),
        {
          // The number and its unit share a baseline, as in the other pp styles.
          type: 'group',
          id: 'line',
          x: 12,
          layout: { direction: 'row', gap: 6 },
          children: [
            {
              type: 'text',
              id: 'value',
              text: PP_TEXT,
              y: 26,
              valign: 'middle',
              font: 'theme.numbers',
              size: 'var(--size)',
              weight: 600,
              colour: 'theme.text',
            },
            themeLabel({
              id: 'unit',
              text: 'PP',
              y: '26 + (var(--size) - 13) * 0.22',
              size: 13,
            }),
          ],
        },
        {
          type: 'group',
          id: 'fc-line',
          x: 12,
          layout: { direction: 'row' },
          children: [
            themeLabel({ id: 'fc-label', text: '{var(--fcLabel)}', y: 56, size: 13 }),
            { type: 'group', id: 'gap', width: "var(--fcLabel) == '' ? 0 : 6", children: [] },
            {
              type: 'text',
              id: 'fc',
              text: "{pp == null or pp.fcNow == null ? '—' : thousands(pp.fcNow)}",
              y: 56,
              valign: 'middle',
              font: 'theme.numbers',
              size: 16,
              weight: 600,
              colour: SECONDARY_TEXT,
            },
          ],
        },
      ],
    },
  ],
});
