/**
 * The key of the stacked difficulty chart: a small swatch and the name of each skill, in the
 * colours the chart draws them in; flashlight is listed only for a play that has it.
 */

import type { StyleNode } from '../../../types.ts';
import { tokenColour } from '../expr.ts';
import { cardText } from './common.ts';
import { chartLook } from './chart-plate.ts';
import type { PartContext } from './common.ts';

export interface LegendSpec {
  readonly id: string;
  /** The width of the key's row, which ends at its right edge. */
  readonly width: number;
}

/** The id part of an entry's name (`speed + reading`: `speed-reading`). */
const slug = (name: string): string => name.replaceAll(' + ', '-');

/**
 * The mark before a name: a rectangle, or a diamond in a look that has them. `diamondId` is the
 * id of a diamond's polygon (a node id is at most 32 characters, so it is not `id` and a suffix).
 */
function swatch(
  id: string,
  diamondId: string,
  spec: { y: number; width: number; height: number; radius: number; diamond?: true } | undefined,
  fill: string,
): StyleNode {
  const { y = 5, width = 18, height = 10, radius = 2 } = spec ?? {};
  if (spec?.diamond === true) {
    // A polygon has no width of its own to lay a row out by: a slot of the mark's size holds it.
    return {
      type: 'group',
      id,
      y,
      width,
      height,
      children: [
        {
          type: 'polygon',
          id: diamondId,
          y: height / 2,
          points: [
            [width / 2, -height / 2],
            [width, 0],
            [width / 2, height / 2],
            [0, 0],
          ],
          fill,
        },
      ],
    };
  }
  return { type: 'rect', id, y, width, height, radius, fill };
}

/** The key of the skills of the difficulty chart, right-aligned in a row of `spec.width`. */
export function legend(context: PartContext, spec: LegendSpec): StyleNode {
  const { skills } = context.tokens;
  const key = chartLook(context.tokens)?.key;
  const colour = tokenColour;
  const all = [
    { name: 'aim', colour: colour(skills.aim), visible: null },
    { name: 'speed', colour: colour(skills.speed), visible: null },
    { name: 'reading', colour: colour(skills.reading), visible: null },
    {
      name: 'flashlight',
      colour: colour(skills.flashlight),
      visible: 'beatmap.strainCurve.flashlight',
    },
  ];
  // Skills drawn in one colour are one entry, named after all of them.
  const entries = all.reduce<{ name: string; colour: string; visible: string | null }[]>(
    (merged, entry) => {
      const last = merged[merged.length - 1];
      if (last !== undefined && last.colour === entry.colour && entry.visible === null) {
        merged[merged.length - 1] = { ...last, name: `${last.name} + ${entry.name}` };
      } else merged.push(entry);
      return merged;
    },
    [],
  );
  return {
    type: 'group',
    id: spec.id,
    x: 0,
    y: 0,
    width: spec.width,
    height: 20,
    layout: { direction: 'row', gap: key?.gap ?? 14, align: 'end' },
    children: entries.map((entry): StyleNode => ({
      type: 'group',
      id: `${spec.id}-${slug(entry.name)}`,
      ...(entry.visible === null ? {} : { visible: entry.visible }),
      hug: true,
      layout: { direction: 'row', gap: 6 },
      children: [
        swatch(
          `${spec.id}-${slug(entry.name)}-swatch`,
          `${spec.id}-${slug(entry.name)}-diamond`,
          key?.swatch,
          entry.colour,
        ),
        cardText(context, {
          id: `${spec.id}-${slug(entry.name)}-name`,
          text: entry.name,
          size: key?.name.size ?? 17,
          weight: key?.name.weight ?? 700,
          colour: key?.name.colour ?? 'theme.muted',
          flat: true,
          // The key of a chart on a plate (of paper or in a frame) is written as a caption.
          ...(key === undefined ? {} : { y: key.name.y, caption: true, fitsSpacing: true }),
        }),
      ],
    })),
  };
}
