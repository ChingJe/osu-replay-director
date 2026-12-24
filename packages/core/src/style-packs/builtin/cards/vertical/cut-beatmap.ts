import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { CUT_COLOURS, cutEdge, cutPlate, diamondMark } from '../../cut-draw.ts';
import { rect } from '../../paper-draw.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { cardText, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { cardFoot, cardHeading } from './beatmap-rows.ts';
import { LEFT, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';

/** Higher than what stands under it by the cut, so that nothing shows in the cut corners. */
const PLATE = { x: LEFT, y: 1186, width: WIDTH, height: 432, cut: 28 } as const;
const MARGIN = 30;
const ROOM = PLATE.width - 2 * MARGIN;
const FOOT = { y: 338, height: 58, stars: 162 } as const;

function stars(context: PartContext): StyleNode {
  const mark = 30;
  return {
    type: 'group',
    id: 'stars',
    visible: 'beatmap.stars.text != null',
    width: FOOT.stars,
    height: FOOT.height,
    children: [
      cutPlate('stars-plate', {
        width: FOOT.stars,
        height: FOOT.height,
        cut: 14,
        fill: ACCENT,
        line: null,
      }),
      {
        type: 'group',
        id: 'stars-mark',
        x: 16,
        y: (FOOT.height - mark) / 2,
        children: diamondMark('stars-diamond', { side: mark, fill: inkOn(ACCENT), ring: ACCENT }),
      },
      onChip(
        cardText(context, {
          id: 'stars-number',
          text: '{beatmap.stars.text}',
          x: 56,
          y: 44,
          valign: 'baseline',
          size: 42,
          weight: 700,
          colour: inkOn(ACCENT),
          font: 'numbers',
          flat: true,
          evenFit: 94,
        }),
      ),
    ],
  };
}

export const CUT_BEATMAP: VerticalCardDrawing = {
  describes:
    'The song, its difficulty, its artist and mapper, the stars, the mods and the tempo on a cut plate under the playfield.',
  nodes: (context) => [
    placed(
      'plate',
      PLATE,
      [
        cutPlate('plate-fill', { ...PLATE, x: 0, y: 0, fill: 'theme.surfaceSolid' }),
        cutEdge('plate-edge', { cut: PLATE.cut, colour: ACCENT }),
        cardHeading(
          context,
          { x: MARGIN, y: 18, width: ROOM, height: 302 },
          {
            title: { size: 90, maxHeight: 160, floor: 0.62 },
            version: { height: 56, y: 46, size: 48, weight: 600, colour: ACCENT },
            credits: { height: 42, size: 34 },
            tempo: { size: 38, weight: 600, colour: CUT_COLOURS.light },
          },
        ),
        rect('rule', {
          x: MARGIN,
          y: 322,
          ...context.motions.wipe(ROOM, { delay: 150, duration: 600 }),
          height: 2,
          fill: CUT_COLOURS.outline,
        }),
        cardFoot(
          context,
          { x: MARGIN, y: FOOT.y, width: ROOM, height: FOOT.height },
          {
            stars: stars(context),
            starsWidth: FOOT.stars,
            gap: 14,
            mods: { size: 40 },
          },
        ),
      ],
      { motion: context.motions.from(-46, 0, { delay: 0, duration: 350 }) },
    ),
  ],
};
