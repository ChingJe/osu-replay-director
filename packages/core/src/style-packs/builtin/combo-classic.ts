import { WIDGET_TEXT_SHADOW, builtinManifest } from './shared.ts';

/**
 * The room the `x` keeps at the right edge of the box, px: it is 22 wide, and a little wider where
 * the system draws letters on whole pixels (Windows).
 */
const SUFFIX_ROOM = 24;

/** A `COMBO` label in the accent over the combo number and a smaller `x` after it. */
export const COMBO_CLASSIC = builtinManifest({
  styleId: 'combo.classic',
  type: 'combo',
  name: 'Classic',
  description: 'The combo as a large number with a small label above it.',
  box: { width: 220, height: 86 },
  place: { x: 24, y: 970 },
  vars: {
    digits:
      '1 + (combo >= 10 ? 1 : 0) + (combo >= 100 ? 1 : 0) + (combo >= 1000 ? 1 : 0) + (combo >= 10000 ? 1 : 0) + (combo >= 100000 ? 1 : 0) + (combo >= 1000000 ? 1 : 0)',
    separators: '(combo >= 1000 ? 1 : 0) + (combo >= 1000000 ? 1 : 0)',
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
      // The number and its `x`, in a group of their own so that the number can end before the `x`.
      type: 'group',
      id: 'number',
      children: [
        {
          // The number and its `x` share a baseline 75.25 px down: the number is 64 px high and
          // the `x` 36 px, each placed by the top of its line. A number wider than the room the
          // `x` leaves it (a `0` is wider than the other digits, a long combo reaches the edge)
          // is squeezed in width to end before it.
          type: 'text',
          id: 'value',
          text: '{thousands(combo)}',
          y: 13.25,
          font: 'inter',
          size: 64,
          weight: 700,
          colour: '#ffffff',
          shadow: WIDGET_TEXT_SHADOW,
          endBefore: { node: 'suffix', gap: 0 },
          shrink: 'x',
        },
        {
          // The `x` follows the digits, 0.64453125 of the size for each and 0.2445 for a comma,
          // so that it does not move as the digits change; it goes no further than where it still
          // ends inside the box.
          type: 'text',
          id: 'suffix',
          text: 'x',
          x: `min((var(--digits) * 0.64453125 + var(--separators) * 0.2445) * 64, box.width - ${SUFFIX_ROOM})`,
          y: 40.375,
          font: 'inter',
          size: 36,
          weight: 700,
          colour: '#ffffff',
          opacity: 0.9,
          shadow: WIDGET_TEXT_SHADOW,
        },
      ],
    },
  ],
});
