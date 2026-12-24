import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import {
  OPAQUE_SURFACE,
  cardCredits,
  cardRow,
  cardStars,
  cardTitle,
  cardVersion,
  mapperRowTempo,
} from './beatmap-parts.ts';
import { LEFT, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';
import { slab } from './slab.ts';

const LEAN = 8;
const DROP = 10;
const PLATE = { x: LEFT, y: 1204, width: WIDTH - DROP, height: 386 } as const;
const MARGIN = 38;
const ROOM = PLATE.width - 2 * MARGIN;
const CHIP = { x: 8, y: -26, width: 236, height: 96, lean: 28 } as const;

function top(context: PartContext): StyleNode {
  const modsX = CHIP.x + CHIP.width + 14;
  const mods = PLATE.width - MARGIN - modsX;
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
      onChip(
        cardStars(context, {
          width,
          height,
          plate: [slab('stars-plate', size, ACCENT)],
          ink: inkOn(ACCENT),
          star: { x: 56, y: 50, radius: 21 },
          number: { x: 84, y: 71, size: 60, room: width - 84 - lean },
        }),
      ),
    ],
    { motion: context.motions.pop(1.8, { delay: 250, duration: 450 }) },
  );
}

function heading(context: PartContext): StyleNode {
  const y = 74;
  const credits = { height: 42, size: 34 } as const;
  const tempo = mapperRowTempo(context, {
    x: ROOM,
    y: credits.size,
    size: 40,
    weight: 900,
    colour: 'theme.text',
    room: 170,
  });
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
          ...cardCredits(context, { ...credits, room: ROOM, end: tempo }),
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
