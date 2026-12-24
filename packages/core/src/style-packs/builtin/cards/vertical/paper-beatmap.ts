import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { inkRect, plate, rect } from '../../paper-draw.ts';
import { RISO_INKS } from '../../riso-inks.ts';
import { ACCENT } from '../expr.ts';
import { placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { cardStars } from './beatmap-parts.ts';
import { cardFoot, cardHeading } from './beatmap-rows.ts';
import { LEFT as PLATE_LEFT, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const { secondInk } = RISO_INKS;
const OFF = 8;
const PLATE = { x: PLATE_LEFT, y: 1180, width: WIDTH - OFF, height: 410 } as const;
const SPINE = 26;
const LEFT = SPINE + 22;
const ROOM = PLATE.width - LEFT - 22;
const FOOT = { y: 334, height: 56, stars: 152 } as const;

function stars(context: PartContext): StyleNode {
  const box = { width: FOOT.stars, height: FOOT.height } as const;
  return onChip(
    cardStars(context, {
      ...box,
      plate: [
        inkRect('stars-ink', box, secondInk, 5, {}, 'translate'),
        rect('stars-plate', { ...box, fill: ACCENT }),
      ],
      ink: 'theme.text',
      star: { x: 30, y: 28, radius: 16 },
      number: { x: 53, y: 43, size: 42, room: 88 },
    }),
  );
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
          { x: LEFT, y: 14, width: ROOM, height: 298 },
          {
            title: { size: 88, maxHeight: 158, floor: 0.62 },
            version: { height: 56, y: 44, size: 46, weight: 700, colour: secondInk },
            credits: { height: 42, size: 34 },
            tempo: { size: 38, weight: 900, colour: 'theme.text' },
          },
        ),
        rect('rule', {
          x: LEFT,
          y: 316,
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
            gap: 15,
            mods: { size: 38 },
          },
        ),
      ],
      { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
    ),
  ],
};
