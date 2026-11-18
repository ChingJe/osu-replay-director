import { FREE_TEXT_SHADOW, builtinManifest, plateNodes, themeLabel } from './shared.ts';

/** The pp so far as one number with a `PP` unit, on the theme's plate or on its own. */
export const PP_PLAIN = builtinManifest({
  styleId: 'pp.plain',
  type: 'pp',
  name: 'Number',
  description: 'The pp so far as a number, on a plate or without one.',
  box: { width: 170, height: 52 },
  place: { x: 1736, y: 136 },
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
    { key: 'decimals', kind: 'number', label: 'Decimals', default: 0, min: 0, max: 2, step: 1 },
    { key: 'plate', kind: 'boolean', label: 'Plate', default: true },
  ],
  vars: {
    // On a plate the text has no shadow; on its own it has the theme's.
    grow: 'not var(--plate) and theme.shadow > 0 ? 1 : 0',
    shadow: 'alpha(#000000, var(--grow) * min(1, theme.shadow * 2))',
    // The pp in units of its last decimal, cut (never rounded up: 99.99 is not 100.0).
    scale: 'var(--decimals) == 0 ? 1 : (var(--decimals) == 1 ? 10 : 100)',
    units: 'floor(max(0, pp ?? 0) * var(--scale) + 0.0000001)',
    whole:
      "pp == null ? '—' : (var(--decimals) == 0 ? thousands(max(0, pp)) : thousands(floor(var(--units) / var(--scale))))",
    dot: "pp == null or var(--decimals) == 0 ? '' : '.'",
    fraction:
      "pp == null or var(--decimals) == 0 ? '' : pad(var(--units) - floor(var(--units) / var(--scale)) * var(--scale), var(--decimals))",
  },
  root: [
    ...plateNodes('var(--plate)'),
    {
      // The row ends 12 px from the right edge, less the shadow's distance that the unit's width
      // counted; the gap to the number is 6 px beside the distance the number's width counted.
      type: 'group',
      id: 'line',
      width: 'box.width - 12 - var(--grow)',
      layout: { direction: 'row', align: 'end' },
      children: [
        {
          type: 'text',
          id: 'value',
          text: '{var(--whole)}{var(--dot)}{var(--fraction)}',
          y: 'box.height / 2 - var(--grow) / 2',
          align: 'right',
          valign: 'middle',
          font: 'theme.numbers',
          size: 'var(--size)',
          weight: 600,
          colour: 'theme.text',
          shadow: FREE_TEXT_SHADOW,
        },
        { type: 'group', id: 'gap', width: '6 + var(--grow)', children: [] },
        {
          ...themeLabel({
            id: 'unit',
            text: 'PP',
            y: 'box.height / 2 + (var(--size) - 13) * 0.22 - var(--grow) / 2',
            size: 13,
          }),
          align: 'right',
          shadow: FREE_TEXT_SHADOW,
        },
      ],
    },
  ],
});
