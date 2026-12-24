import type { StyleNode } from '../types.ts';
import { builtinManifest } from './shared.ts';

/** The size of a key, the gap between the two and the width of a key's rule. */
const KEY = { size: 72, gap: 16, radius: 10, border: 2.5 } as const;

/** The text on a held key. */
const LIT_TEXT = '#0b1220';

/** A key's plate: a fill, and a rule drawn along the middle of the stroke the fill ends at. */
function plate(
  id: string,
  visible: string | undefined,
  fill: string,
  fillAlpha: number,
  ruleAlpha: number,
): StyleNode[] {
  const inset = KEY.border / 2;
  const when = visible === undefined ? {} : { visible };
  return [
    {
      type: 'rect',
      id: `${id}-fill`,
      ...when,
      x: inset,
      y: inset,
      width: KEY.size - KEY.border,
      height: KEY.size - KEY.border,
      radius: KEY.radius - inset,
      fill: `alpha(${fill}, ${fillAlpha})`,
    },
    {
      type: 'rect',
      id: `${id}-rule`,
      ...when,
      width: KEY.size,
      height: KEY.size,
      radius: KEY.radius,
      stroke: { width: KEY.border, colour: `alpha(#ffffff, ${ruleAlpha})` },
    },
  ];
}

/** One of the two keys: its plate, lit while held, its label and (as an option) its count. */
function key(index: 1 | 2): StyleNode {
  const top = (index - 1) * (KEY.size + KEY.gap);
  const held = `k${index}.pressed`;
  // White text, tinted: the dark colour while held.
  const tint = `${held} ? ${LIT_TEXT} : #ffffff`;
  const centre = KEY.size / 2;
  return {
    type: 'group',
    id: `key-${index}`,
    y: top,
    width: KEY.size,
    height: KEY.size,
    children: [
      ...plate(`idle-${index}`, undefined, '#0a0c12', 0.5, 0.4),
      ...plate(`lit-${index}`, held, 'theme.accent', 1, 1),
      {
        type: 'text',
        onChip: held,
        id: `label-${index}`,
        text: `{k${index}.label}`,
        x: centre,
        y: 'var(--counts) ? 25 : 36',
        align: 'center',
        valign: 'middle',
        font: 'inter',
        size: 18,
        weight: 700,
        colour: '#ffffff',
        tint,
      },
      {
        type: 'text',
        onChip: held,
        id: `count-${index}`,
        visible: 'var(--counts)',
        text: `{k${index}.count}`,
        x: centre,
        y: 46,
        align: 'center',
        valign: 'middle',
        font: 'inter',
        size: 15,
        weight: 400,
        colour: '#ffffff',
        tint,
        opacity: 0.85,
      },
    ],
  };
}

/** The two keys one above the other, each filled with the accent while held. */
export const KEYS_CLASSIC = builtinManifest({
  styleId: 'keys.classic',
  type: 'keys',
  name: 'Classic',
  description: 'Two keys, each lit while it is held, with their labels and press counts.',
  box: { width: KEY.size, height: 2 * KEY.size + KEY.gap },
  place: { x: 1832, y: 380 },
  params: [{ key: 'counts', kind: 'boolean', label: 'Show counts', default: true }],
  root: [key(1), key(2)],
});
