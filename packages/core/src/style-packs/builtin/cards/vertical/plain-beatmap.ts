import type { StyleNode } from '../../../types.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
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

const PLATE = { x: 120, y: 1222, width: 840, height: 361 } as const;
const MARGIN = 32;
const ROOM = PLATE.width - 2 * MARGIN;
const RULE = 6;

/** The row of the stars, the mods and the tempo. */
const FOOT = { y: 284, height: 56, stars: 176, lean: 14, bpm: 190, gap: 18 } as const;

/** The title and the two rows under it, centred in the height the row of the stars leaves. */
function heading(context: PartContext): StyleNode {
  return placed(
    'heading',
    { x: MARGIN, y: RULE, width: ROOM, height: FOOT.y - RULE },
    [
      placed(
        'heading-rows',
        { x: 0, y: 0 },
        [
          placed(
            'heading-title',
            { x: 0, y: 0 },
            // The height leaves the rows under the title theirs.
            [cardTitle(context, { width: ROOM, size: 92, maxHeight: 162, floor: 0.6 })],
            { extra: { hug: true } },
          ),
          cardRow('heading-version', 56, [
            cardVersion(context, { y: 46, size: 48, weight: 800, colour: ACCENT, room: ROOM }),
          ]),
          cardCredits(context, { height: 42, size: 34, room: ROOM, mappedBy: 236, mapper: 270 }),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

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

function foot(context: PartContext): StyleNode {
  const modsRoom = ROOM - FOOT.stars - FOOT.bpm - 2 * FOOT.gap;
  return placed('foot', { x: MARGIN, y: FOOT.y, width: ROOM, height: FOOT.height }, [
    placed(
      'foot-left',
      { x: 0, y: 0, height: FOOT.height },
      [
        stars(context),
        placed(
          'mods',
          { x: 0, y: 0, width: modsRoom, height: FOOT.height },
          modChips(context, {
            id: 'mod-chips',
            size: 40,
            width: modsRoom,
            align: 'start',
            fitsWidth: true,
          }),
          { visible: 'var(--showMods)' },
        ),
      ],
      { extra: { layout: { direction: 'row', gap: FOOT.gap } } },
    ),
    cardTempo(context, {
      x: ROOM,
      y: 42,
      align: 'right',
      size: 38,
      weight: 700,
      colour: SECONDARY_TEXT,
      room: FOOT.bpm,
    }),
  ]);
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
        heading(context),
        foot(context),
      ],
      { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
    ),
  ],
};
