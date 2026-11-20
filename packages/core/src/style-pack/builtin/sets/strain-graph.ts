import type { StyleNode, StylePackManifest } from '../../types.ts';
import { HAS_SECTIONS, curveNode } from '../strain-shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** The height of the strip under the graph that holds the legend. */
const LEGEND_HEIGHT = 30;

/** A legend entry: a swatch in the skill's colour and its name, from `x`. */
function legendEntry(
  tokens: SetTokens,
  skill: 'aim' | 'speed',
  label: string,
  x: number,
): StyleNode[] {
  return [
    {
      type: 'rect',
      id: `${skill}-swatch`,
      x,
      y: 'var(--graphHeight) + 11',
      width: 18,
      height: 8,
      fill: `var(--${skill})`,
    },
    setText(tokens, {
      id: `${skill}-name`,
      text: label,
      x: x + 24,
      y: 'var(--graphHeight) + 15',
      size: 14,
      weight: 600,
      font: 'theme.body',
    }),
  ];
}

/**
 * The aim and speed strain of the beatmap as two filled areas with the aim's outline, the part
 * not played yet dimmed, a line where the play is and a legend under it.
 */
export function strainGraphSet(tokens: SetTokens): StylePackManifest {
  // A strain of 1 is a pixel below the graph's top, so that the aim's outline stays in the box.
  const heightOf = (skill: 'aim' | 'speed'): string =>
    `1 + (1 - item.${skill}) * (var(--graphHeight) - 2)`;
  const area = (skill: 'aim' | 'speed'): StyleNode =>
    curveNode({
      id: `${skill}-area`,
      width: 'var(--graphWidth)',
      y: heightOf(skill),
      bottom: 'var(--graphHeight)',
      paint: { fill: `alpha(mix(var(--${skill}), #000000, 0.45), 0.85)` },
    });
  return setManifest(tokens, 'strainGraph', {
    description: 'Aim and speed strain as filled areas, the unplayed part dimmed.',
    ...boxAndPlace('strainGraph'),
    params: [
      { key: 'aim', kind: 'colour', label: 'Aim colour', default: '#7fdc8a' },
      { key: 'speed', kind: 'colour', label: 'Speed colour', default: '#c97a6c' },
      { key: 'legend', kind: 'boolean', label: 'Legend', default: true },
      { key: 'dim', kind: 'boolean', label: 'Dim the part not played', default: true },
    ],
    vars: {
      graphWidth: 'box.width',
      graphHeight: `box.height - ${LEGEND_HEIGHT}`,
      // The played part and the line move by the half pixel.
      right: 'round((strains.position ?? 0) * var(--graphWidth) * 2) / 2',
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: HAS_SECTIONS,
        width: 'box.width',
        height: 'box.height',
        children: [
          area('aim'),
          curveNode({
            id: 'aim-line',
            width: 'var(--graphWidth)',
            y: heightOf('aim'),
            paint: { stroke: { width: 1.5, colour: 'var(--aim)' } },
          }),
          area('speed'),
          {
            type: 'rect',
            id: 'dim',
            visible: 'var(--dim)',
            x: 'var(--right)',
            width: 'max(0, var(--graphWidth) - var(--right))',
            height: 'var(--graphHeight)',
            fill: 'alpha(#000000, 0.55)',
          },
          {
            type: 'rect',
            id: 'marker',
            visible: 'var(--right) > 0 and var(--right) < var(--graphWidth)',
            x: 'var(--right) - 1',
            width: 2,
            height: 'var(--graphHeight)',
            fill: tokens.palette.playhead,
          },
          {
            type: 'group',
            id: 'legend',
            visible: 'var(--legend)',
            children: [
              ...legendEntry(tokens, 'aim', 'aim', 14),
              ...legendEntry(tokens, 'speed', 'speed', 90),
            ],
          },
        ],
      },
    ],
  });
}
