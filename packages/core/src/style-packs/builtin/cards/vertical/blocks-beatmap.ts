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
  cardTempo,
  cardTitle,
  cardVersion,
} from './beatmap-parts.ts';
import { LEFT, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const PLATE = { x: LEFT, y: 1184, width: WIDTH, height: 410 } as const;
const GAP = 6;
const TOP = { height: 88, stars: 176, bpm: 176 } as const;
const MARGIN = 28;
const ROOM = PLATE.width - 2 * MARGIN;
const BAR = 14;
const RAISED = 'mix(theme.surfaceSolid, theme.text, 0.12)';

function top(context: PartContext): StyleNode {
  const { height, stars, bpm } = TOP;
  const modsX = stars + GAP;
  const modsWidth = PLATE.width - stars - bpm - 2 * GAP;
  const fill = (width: number, colour: string, id: string): StyleNode => ({
    type: 'rect',
    id,
    width,
    height,
    fill: colour,
  });
  return placed('top', { x: 0, y: 0, width: PLATE.width, height }, [
    onChip(
      cardStars(context, {
        width: stars,
        height,
        plate: [fill(stars, ACCENT, 'stars-plate')],
        ink: inkOn(ACCENT),
        star: { x: 34, y: 45, radius: 18 },
        number: { x: 60, y: 62, size: 50, room: stars - 60 - 12 },
      }),
    ),
    placed('mods-block', { x: modsX, y: 0, width: modsWidth, height }, [
      fill(modsWidth, RAISED, 'mods-plate'),
      placed(
        'mods',
        { x: 10, y: 13, width: modsWidth - 20, height: 62 },
        modChips(context, {
          id: 'mod-chips',
          size: 44,
          width: modsWidth - 20,
          align: 'center',
          fitsWidth: true,
        }),
        { visible: 'var(--showMods)' },
      ),
    ]),
    placed('bpm-block', { x: PLATE.width - bpm, y: 0, width: bpm, height }, [
      fill(bpm, 'theme.text', 'bpm-plate'),
      onChip(
        cardTempo(context, {
          x: bpm / 2,
          y: 60,
          align: 'center',
          size: 44,
          weight: 800,
          colour: inkOn('theme.text'),
          room: bpm - 16,
        }),
      ),
    ]),
  ]);
}

function heading(context: PartContext): StyleNode {
  const y = TOP.height + GAP;
  return placed(
    'heading',
    { x: MARGIN, y, width: ROOM, height: PLATE.height - BAR - y },
    [
      placed(
        'heading-rows',
        { x: 0, y: 0 },
        [
          placed(
            'heading-title',
            { x: 0, y: 0 },
            [cardTitle(context, { width: ROOM, size: 96, maxHeight: 158, floor: 0.6 })],
            { extra: { hug: true } },
          ),
          cardRow('heading-version', 58, [
            cardVersion(context, { y: 46, size: 48, weight: 800, colour: ACCENT, room: ROOM }),
          ]),
          ...cardCredits(context, { height: 42, size: 34, room: ROOM }),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

export const BLOCKS_BEATMAP: VerticalCardDrawing = {
  describes:
    'Blocks under the playfield: the stars, the mods and the tempo over the song, its difficulty, its artist and mapper.',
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
          id: 'plate-bar',
          y: PLATE.height - BAR,
          ...context.motions.wipe(PLATE.width, { delay: 100, duration: 600 }),
          height: BAR,
          fill: ACCENT,
        },
        top(context),
        heading(context),
      ],
      { motion: context.motions.from(0, 46, { delay: 0, duration: 350 }) },
    ),
  ],
};
