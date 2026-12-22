import { builtinManifest, plateNodes, themeLabel } from './shared.ts';

/** The padding of the box: the label starts, and the numbers end, this far from the edges. */
const PADDING = 16;

/** The room of the numbers, px: from a gap after the label to the right padding. */
const ROOM = 130;

/**
 * An info box on the theme's plate: `COMBO` on the left, the combo on the right, and (as an
 * option) ` / <the beatmap's max combo>x` after it in the muted colour. The numbers are in a row
 * that ends at the right padding.
 */
export const COMBO_BOX = builtinManifest({
  styleId: 'combo.box',
  type: 'combo',
  name: 'Info box',
  description: 'The combo in a box, with the beatmap’s highest combo after it.',
  box: { width: 220, height: 64 },
  place: { x: 580, y: 996 },
  params: [{ key: 'max', kind: 'boolean', label: 'Show max combo', default: true }],
  vars: { show: 'var(--max) and beatmap.maxCombo != null' },
  root: [
    ...plateNodes(),
    {
      ...themeLabel({ id: 'label', text: 'Combo', y: 32, size: 13, fitsSpacing: true }),
      x: PADDING,
    },
    {
      type: 'group',
      id: 'numbers',
      width: `box.width - ${PADDING}`,
      layout: { direction: 'row', align: 'end' },
      children: [
        {
          // Numbers wider than their room are drawn smaller as a whole, about the right padding
          // and the middle, so that they stay clear of the label.
          type: 'group',
          id: 'line',
          hug: true,
          origin: ['100%', '50%'],
          fitWidth: ROOM,
          layout: { direction: 'row' },
          children: [
            {
              type: 'text',
              id: 'value',
              text: '{thousands(combo)}',
              y: 32,
              align: 'right',
              valign: 'middle',
              font: 'theme.numbers',
              size: 32,
              weight: 600,
              colour: 'theme.text',
            },
            {
              // The smaller number sits a little lower, so that the two share a baseline.
              type: 'text',
              id: 'rest',
              text: "{var(--show) ? ' / ' : ''}{var(--show) ? thousands(beatmap.maxCombo ?? 0) : ''}x",
              y: 34.2,
              align: 'right',
              valign: 'middle',
              font: 'theme.numbers',
              size: 22,
              weight: 600,
              colour: 'theme.muted',
            },
          ],
        },
      ],
    },
  ],
});
