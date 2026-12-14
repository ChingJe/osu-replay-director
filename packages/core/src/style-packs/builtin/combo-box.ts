import { builtinManifest, plateNodes, themeLabel } from './shared.ts';

/** The padding of the box: the label starts, and the numbers end, this far from the edges. */
const PADDING = 16;

/**
 * The room of the numbers, px: from a gap after the label to the right padding. Numbers that need
 * more are drawn smaller, both by about as much.
 */
const ROOM = 130;

/** The sizes of the combo and of what follows it, px. */
const VALUE_SIZE = 32;
const REST_SIZE = 22;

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
  vars: {
    show: 'var(--max) and beatmap.maxCombo != null',
    rest: "var(--show) ? ' / ' + thousands(beatmap.maxCombo ?? 0) + 'x' : 'x'",
    // How wide each would be, by its characters (the two spaces and the stroke of the slash count
    // as one): only their ratio counts, to share the room.
    valueWidth: `length(fixed(combo, 0)) * ${VALUE_SIZE}`,
    restWidth: `(length(var(--rest)) - (var(--show) ? 2 : 0)) * ${REST_SIZE}`,
    share: 'var(--valueWidth) / (var(--valueWidth) + var(--restWidth))',
  },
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
          type: 'text',
          id: 'value',
          text: '{combo}',
          y: 32,
          align: 'right',
          valign: 'middle',
          font: 'theme.numbers',
          size: VALUE_SIZE,
          maxWidth: `${ROOM} * var(--share)`,
          shrink: 'both',
          weight: 600,
          colour: 'theme.text',
        },
        {
          // The smaller number sits a little lower, so that the two share a baseline.
          type: 'text',
          id: 'rest',
          text: '{var(--rest)}',
          y: 34.2,
          align: 'right',
          valign: 'middle',
          font: 'theme.numbers',
          size: REST_SIZE,
          maxWidth: `${ROOM} * (1 - var(--share))`,
          shrink: 'both',
          weight: 600,
          colour: 'theme.muted',
        },
      ],
    },
  ],
});
