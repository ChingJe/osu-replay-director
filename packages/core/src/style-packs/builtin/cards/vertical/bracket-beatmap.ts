import type { StyleNode } from '../../../types.ts';
import { brackets } from '../../bracket-draw.ts';
import { rect } from '../../paper-draw.ts';
import { tickRow } from '../../tick-scale.ts';
import { ACCENT } from '../expr.ts';
import { placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { cardStars } from './beatmap-parts.ts';
import { cardFoot, cardHeading } from './beatmap-rows.ts';
import { LEFT, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const SCREEN = { x: LEFT, y: 1180, width: WIDTH, height: 414 } as const;
const MARGIN = 32;
const ROOM = SCREEN.width - 2 * MARGIN;
const FOOT = { y: 338, height: 56, stars: 158 } as const;
const TICKS = 60;

function stars(context: PartContext): StyleNode {
  return cardStars(context, {
    width: FOOT.stars,
    height: FOOT.height,
    plate: [
      brackets('stars-frame', { width: FOOT.stars, height: FOOT.height, arm: 14, stroke: 3 }),
    ],
    ink: ACCENT,
    star: { x: 29, y: 28, radius: 14 },
    number: { x: 50, y: 42, size: 40, room: 98 },
  });
}

export const BRACKET_BEATMAP: VerticalCardDrawing = {
  describes:
    'The song, its difficulty, its artist and mapper, the stars, the mods and the tempo on a dark screen in brackets under the playfield.',
  nodes: (context) => [
    placed(
      'plate',
      SCREEN,
      [
        rect('screen', {
          width: SCREEN.width,
          height: SCREEN.height,
          fill: 'theme.surfaceSolid',
        }),
        brackets('screen-frame', {
          x: 8,
          y: 8,
          width: SCREEN.width - 16,
          height: SCREEN.height - 16,
          arm: 46,
          stroke: 5,
          colour: ACCENT,
        }),
        cardHeading(
          context,
          { x: MARGIN, y: 18, width: ROOM, height: 292 },
          {
            title: { size: 82, maxHeight: 152, floor: 0.62 },
            version: { height: 56, y: 43, size: 44, weight: 600, colour: ACCENT },
            credits: { height: 42, size: 32 },
          },
        ),
        tickRow({
          id: 'scale',
          itemId: 'scale-tick',
          count: TICKS + 1,
          every: 10,
          long: 14,
          short: 7,
          x: `${MARGIN} + index * ${(ROOM - 1) / TICKS}`,
          y: (_isLong, height) => `322 - (${height})`,
          fill: 'theme.muted',
        }),
        rect('scale-line', {
          x: MARGIN,
          y: 322,
          ...context.motions.wipe(ROOM, { delay: 150, duration: 600 }),
          height: 3,
          fill: ACCENT,
        }),
        cardFoot(
          context,
          { x: MARGIN, y: FOOT.y, width: ROOM, height: FOOT.height },
          {
            stars: stars(context),
            starsWidth: FOOT.stars,
            gap: 14,
            mods: { size: 38, brackets: { arm: 11, stroke: 3 } },
            tempo: { y: 42, size: 36, weight: 600, colour: 'theme.text', room: 156 },
          },
        ),
      ],
      { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
    ),
  ],
};
