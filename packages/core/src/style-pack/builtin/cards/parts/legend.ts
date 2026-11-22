/**
 * The key of the stacked difficulty chart: a small swatch and the name of each skill, in the
 * colours the chart draws them in; flashlight is listed only for a play that has it.
 */

import type { StyleNode } from '../../../types.ts';
import { ACCENT } from '../expr.ts';
import { cardText } from './common.ts';
import type { PartContext } from './common.ts';

export interface LegendSpec {
  readonly id: string;
  /** The width of the key's row, which ends at its right edge. */
  readonly width: number;
}

/** The key of the skills of the difficulty chart, right-aligned in a row of `spec.width`. */
export function legend(context: PartContext, spec: LegendSpec): StyleNode {
  const { skills } = context.tokens;
  const colour = (value: string): string => (value === 'accent' ? ACCENT : value);
  const entries = [
    { name: 'aim', colour: skills.aim, visible: null },
    { name: 'speed', colour: colour(skills.speed), visible: null },
    { name: 'reading', colour: skills.reading, visible: null },
    { name: 'flashlight', colour: skills.flashlight, visible: 'beatmap.strainCurve.flashlight' },
  ];
  return {
    type: 'group',
    id: spec.id,
    x: 0,
    y: 0,
    width: spec.width,
    height: 20,
    layout: { direction: 'row', gap: 14, align: 'end' },
    children: entries.map((entry): StyleNode => ({
      type: 'group',
      id: `${spec.id}-${entry.name}`,
      ...(entry.visible === null ? {} : { visible: entry.visible }),
      hug: true,
      layout: { direction: 'row', gap: 6 },
      children: [
        {
          type: 'rect',
          id: `${spec.id}-${entry.name}-swatch`,
          y: 5,
          width: 18,
          height: 10,
          radius: 2,
          fill: entry.colour,
        },
        cardText(context, {
          id: `${spec.id}-${entry.name}-name`,
          text: entry.name,
          size: 17,
          weight: 700,
          colour: 'theme.muted',
          flat: true,
        }),
      ],
    })),
  };
}
