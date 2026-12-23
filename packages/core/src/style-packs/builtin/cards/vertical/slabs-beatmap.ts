import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import {
  OPAQUE_SURFACE,
  cardCredits,
  cardRow,
  cardStars,
  cardTempo,
  cardTitle,
  cardVersion,
} from './beatmap-parts.ts';
import type { VerticalCardDrawing } from './drawing.ts';
import { slab } from './slab.ts';

const PLATE = { x: 104, y: 1222, width: 872, height: 368 } as const;
const LEAN = 14;
const DROP = 10;
const MARGIN = 46;
const ROOM = PLATE.width - 2 * MARGIN;
/** The chip of the star rating, which stands out over the edge of the plate. */
const CHIP = { x: 14, y: -26, width: 262, height: 96, lean: 28 } as const;

function top(context: PartContext): StyleNode {
  const bpm = 210;
  const modsX = CHIP.x + CHIP.width + 20;
  const mods = PLATE.width - MARGIN - bpm - 16 - modsX;
  return placed('top', { x: 0, y: 0, width: PLATE.width, height: 76 }, [
    placed(
      'mods',
      { x: modsX, y: 14, width: mods, height: 56 },
      modChips(context, {
        id: 'mod-chips',
        size: 40,
        width: mods,
        align: 'start',
        fitsWidth: true,
      }),
      { visible: 'var(--showMods)' },
    ),
    cardTempo(context, {
      x: PLATE.width - MARGIN,
      y: 57,
      align: 'right',
      size: 44,
      weight: 900,
      colour: 'theme.text',
      room: bpm,
    }),
  ]);
}

function chip(context: PartContext): StyleNode {
  const { x, y, width, height, lean } = CHIP;
  const size = { width, height, lean };
  return placed(
    'chip',
    { x, y, width, height },
    [
      { ...slab('chip-shadow', size, '#000000'), x: 8, y: 8 },
      cardStars(context, {
        width,
        height,
        plate: [slab('stars-plate', size, ACCENT)],
        ink: inkOn(ACCENT),
        star: { x: 66, y: 50, radius: 24 },
        number: { x: 98, y: 72, size: 66, room: width - 98 - lean },
      }),
    ],
    { motion: context.motions.pop(1.8, { delay: 250, duration: 450 }) },
  );
}

function heading(context: PartContext): StyleNode {
  const y = 78;
  return placed(
    'heading',
    { x: MARGIN, y, width: ROOM, height: PLATE.height - y - 4 },
    [
      placed(
        'heading-rows',
        { x: 0, y: 0 },
        [
          placed(
            'heading-title',
            { x: 0, y: 0 },
            [
              cardTitle(context, {
                width: ROOM,
                size: 92,
                maxHeight: 160,
                floor: 0.6,
                shadow: { x: 5, y: 5, alpha: 1 },
              }),
            ],
            { extra: { hug: true } },
          ),
          cardRow('heading-version', 58, [
            cardVersion(context, { y: 46, size: 46, weight: 900, colour: ACCENT, room: ROOM }),
          ]),
          cardCredits(context, { height: 42, size: 34, room: ROOM, mappedBy: 236, mapper: 270 }),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

export const SLABS_BEATMAP: VerticalCardDrawing = {
  describes:
    'A leaning slab under the playfield with the song, its difficulty, its artist and mapper, the stars on a chip that stands out over its edge.',
  nodes: (context) => [
    placed(
      'plate',
      PLATE,
      [
        { ...slab('plate-shadow', { ...PLATE, lean: LEAN }, ACCENT), x: DROP, y: DROP },
        slab('plate-fill', { ...PLATE, lean: LEAN }, OPAQUE_SURFACE),
        top(context),
        heading(context),
        chip(context),
      ],
      { motion: context.motions.from(-120, 0, { delay: 0, duration: 380 }) },
    ),
  ],
};
