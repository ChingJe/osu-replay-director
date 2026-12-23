import type { StyleNode } from '../../../types.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { OPAQUE_SURFACE, cardStars } from './beatmap-parts.ts';
import { cardFoot, cardHeading } from './beatmap-rows.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const PLATE = { x: 120, y: 1222, width: 840, height: 361 } as const;
const MARGIN = 32;
const ROOM = PLATE.width - 2 * MARGIN;
const RULE = 6;

/** The row of the stars, the mods and the tempo. */
const FOOT = { y: 284, height: 56, stars: 176, lean: 14, bpm: 190, gap: 18 } as const;

const HEADING = { x: MARGIN, y: RULE, width: ROOM, height: FOOT.y - RULE } as const;

function stars(context: PartContext): StyleNode {
  const { stars: width, height, lean } = FOOT;
  return cardStars(context, {
    width,
    height,
    plate: [
      {
        type: 'polygon',
        id: 'stars-plate',
        points: [
          [lean, 0],
          [width, 0],
          [width - lean, height],
          [0, height],
        ],
        fill: ACCENT,
      },
    ],
    ink: inkOn(ACCENT),
    star: { x: 40, y: 28, radius: 17 },
    number: { x: 66, y: 43, size: 42, room: 88 },
  });
}

export const PLAIN_BEATMAP: VerticalCardDrawing = {
  describes:
    'The song, its difficulty, its artist and mapper, the stars, the mods and the tempo on one plate under the playfield.',
  nodes: (context) => [
    placed(
      'plate',
      PLATE,
      [
        {
          type: 'rect',
          id: 'plate-fill',
          width: PLATE.width,
          height: PLATE.height,
          fill: OPAQUE_SURFACE,
        },
        {
          type: 'rect',
          id: 'plate-rule',
          ...context.motions.wipe(PLATE.width, { delay: 0, duration: 600 }),
          height: RULE,
          fill: ACCENT,
        },
        cardHeading(context, HEADING, {
          // The height leaves the rows under the title theirs.
          title: { size: 92, maxHeight: 162, floor: 0.6 },
          version: { height: 56, y: 46, size: 48, weight: 800, colour: ACCENT },
          credits: { height: 42, size: 34, mappedBy: 236, mapper: 270 },
        }),
        cardFoot(
          context,
          { x: MARGIN, y: FOOT.y, width: ROOM, height: FOOT.height },
          {
            stars: stars(context),
            starsWidth: FOOT.stars,
            gap: FOOT.gap,
            mods: { size: 40 },
            tempo: { y: 42, size: 38, weight: 700, colour: SECONDARY_TEXT, room: FOOT.bpm },
          },
        ),
      ],
      { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
    ),
  ],
};
