import type { StyleNode } from '../../../types.ts';
import { inkRect, plate, rect } from '../../paper-draw.ts';
import { RISO_INKS } from '../../riso-inks.ts';
import { ACCENT } from '../expr.ts';
import { placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { cardStars } from './beatmap-parts.ts';
import { cardFoot, cardHeading } from './beatmap-rows.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const { secondInk } = RISO_INKS;
const OFF = 8;
const PLATE = { x: 120, y: 1212, width: 832, height: 382 } as const;
/** The spine along the left edge. */
const SPINE = 26;
const LEFT = SPINE + 28;
const ROOM = PLATE.width - LEFT - 32;
const FOOT = { y: 304, height: 56, stars: 172 } as const;

function stars(context: PartContext): StyleNode {
  const box = { width: FOOT.stars, height: FOOT.height } as const;
  return cardStars(context, {
    ...box,
    plate: [
      inkRect('stars-ink', box, secondInk, 5, {}, 'translate'),
      rect('stars-plate', { ...box, fill: ACCENT }),
    ],
    ink: 'theme.text',
    star: { x: 34, y: 28, radius: 17 },
    number: { x: 60, y: 43, size: 42, room: 98 },
  });
}

export const PAPER_BEATMAP: VerticalCardDrawing = {
  describes:
    'The song, its difficulty, its artist and mapper, the stars, the mods and the tempo on a sheet of paper under the playfield.',
  nodes: (context) => [
    placed(
      'plate',
      PLATE,
      [
        plate(secondInk, 'sheet', {
          width: PLATE.width,
          height: PLATE.height,
          fill: 'theme.surfaceSolid',
          off: OFF,
        }),
        rect('spine', { width: SPINE, height: PLATE.height, fill: ACCENT }),
        cardHeading(
          context,
          { x: LEFT, y: 14, width: ROOM, height: 268 },
          {
            title: { size: 88, maxHeight: 158, floor: 0.62 },
            version: { height: 56, y: 44, size: 46, weight: 700, colour: secondInk },
            credits: { height: 42, size: 34, mappedBy: 236, mapper: 260 },
          },
        ),
        rect('rule', {
          x: LEFT,
          y: 286,
          ...context.motions.wipe(ROOM, { delay: 150, duration: 600 }),
          height: 3,
          fill: 'theme.text',
        }),
        cardFoot(
          context,
          { x: LEFT, y: FOOT.y, width: ROOM, height: FOOT.height },
          {
            stars: stars(context),
            starsWidth: FOOT.stars,
            gap: 22,
            mods: { size: 38 },
            tempo: { y: 42, size: 38, weight: 900, colour: 'theme.text', room: 190 },
          },
        ),
      ],
      { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
    ),
  ],
};
