import type { StyleNode } from '../../../types.ts';
import { starPoints } from '../../shared.ts';
import { ACCENT } from '../expr.ts';
import { cardText, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { cardCredits, cardRow, cardTempo, cardTitle, cardVersion } from './beatmap-parts.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const PLATE = { x: 120, y: 1222, width: 840, height: 378 } as const;
const MARGIN = 28;
const ROOM = PLATE.width - 2 * MARGIN;
const INK = 'theme.text';
const TOP = 76;

/**
 * The beatmap's picture under a cover as light or as dark as the text is not. It is opaque: the
 * elements of the play stand behind the card.
 */
function ground(): StyleNode[] {
  const { width, height } = PLATE;
  const box = { width, height };
  const cover = `(luma(${INK}) > 0.18 ? #0c0c0d : #f2efe8)`;
  return [
    { type: 'rect', id: 'ground', ...box, fill: cover },
    { type: 'image', id: 'ground-picture', src: 'beatmap.background', fit: 'cover', ...box },
    { type: 'rect', id: 'ground-cover', ...box, fill: `alpha(${cover}, 0.84)` },
  ];
}

const rule = (id: string, y: number, width: number | string, colour: string): StyleNode => ({
  type: 'rect',
  id,
  y,
  width,
  height: 2,
  fill: colour,
});

/** The star rating, the mods and the tempo in a line. */
function top(context: PartContext): StyleNode {
  const stars = 190;
  const bpm = 220;
  const mods = ROOM - stars - bpm - 30;
  return placed('top', { x: MARGIN, y: 0, width: ROOM, height: TOP }, [
    placed(
      'stars',
      { x: 0, y: 0 },
      [
        {
          type: 'polygon',
          id: 'stars-star',
          x: 16,
          y: 38,
          points: starPoints(16),
          fill: ACCENT,
        },
        cardText(context, {
          id: 'stars-number',
          text: '{beatmap.stars.text}',
          x: 44,
          y: 54,
          valign: 'baseline',
          size: 46,
          weight: 500,
          colour: INK,
          font: 'numbers',
          evenFit: stars - 44,
        }),
      ],
      { visible: 'beatmap.stars.text != null' },
    ),
    placed(
      'mods',
      { x: stars + 15, y: 10, width: mods, height: 56 },
      modChips(context, {
        id: 'mod-chips',
        size: 38,
        width: mods,
        align: 'center',
        fitsWidth: true,
      }),
      { visible: 'var(--showMods)' },
    ),
    cardTempo(context, {
      x: ROOM,
      y: 54,
      align: 'right',
      size: 42,
      weight: 400,
      colour: INK,
      room: bpm,
    }),
  ]);
}

function heading(context: PartContext): StyleNode {
  return placed(
    'heading',
    { x: MARGIN, y: TOP + 2, width: ROOM, height: PLATE.height - TOP - 4 },
    [
      placed(
        'heading-rows',
        { x: 0, y: 0 },
        [
          placed(
            'heading-title',
            { x: 0, y: 0 },
            [
              {
                ...cardTitle(context, { width: ROOM, size: 104, maxHeight: 166, floor: 0.56 }),
                bleed: 32,
              },
            ],
            { extra: { hug: true } },
          ),
          cardRow('heading-version', 58, [
            cardVersion(context, { y: 44, size: 42, weight: 500, colour: ACCENT, room: ROOM }),
          ]),
          cardCredits(context, {
            height: 42,
            size: 34,
            room: ROOM,
            mappedBy: 236,
            mapper: 270,
            weight: 400,
            colour: INK,
          }),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: 0 } } },
      ),
    ],
    { extra: { centerY: true } },
  );
}

export const LINES_BEATMAP: VerticalCardDrawing = {
  describes:
    'The song in italics on the darkened picture of the beatmap, between thin lines, under the stars, the mods and the tempo.',
  nodes: (context) => {
    const wipe = context.motions.wipe(PLATE.width, { delay: 0, duration: 700 });
    return [
      placed(
        'plate',
        PLATE,
        [
          ...ground(),
          rule('rule-top', 0, wipe.width, INK),
          { ...rule('rule-middle', TOP, ROOM, 'alpha(theme.text, 0.4)'), x: MARGIN },
          rule('rule-bottom', PLATE.height - 2, wipe.width, INK),
          top(context),
          heading(context),
        ],
        {
          motion: { opacity: context.motions.progress({ delay: 0, duration: 500 }) },
        },
      ),
    ];
  },
};
