/** The play's place on the leaderboard of a vertical video, and how far the next one is. */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import {
  BOARD_VARS,
  NAME_TEXT,
  ORDER_PARAM,
  SIZE_PARAM,
  boardRoot,
} from '../leaderboard-shared.ts';
import { PP_GLIDE, inkMuted, inkText, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { VerticalPlain } from './variant-token-types.ts';
import { VERTICAL_BOXES, onBaseline, verticalPlace } from './vertical-geometry.ts';

const { width: WIDTH, height: HEIGHT } = VERTICAL_BOXES.leaderboard;

const VALUE = '(var(--byPp) ? item.pp : item.score)';
const GAP = `abs(${VALUE} - var(--you))`;
const KNOWN = `${VALUE} != null and var(--you) != null`;

/** The gap, a score of a million or more shortened: one expression would be longer than one may be. */
const GAP_TEXT = [
  `{var(--byPp) ? (${GAP} < 9.95 ? fixed(${GAP}, 1) : thousands(${GAP})) : ''}`,
  `{var(--byPp) or ${GAP} >= 999999.5 ? '' : thousands(${GAP})}`,
  `{var(--byPp) or ${GAP} < 999999.5 or ${GAP} >= 999500000 ? '' : fixed(${GAP} / 1000000, ${GAP} < 99950000 ? 2 : 0) + 'M'}`,
  `{var(--byPp) or ${GAP} < 999500000 ? '' : fixed(${GAP} / 1000000000, 2) + 'B'}`,
].join('');

/**
 * How many places above the play a row stands, less one: 0 for the next place, -2 for the row
 * under the play (it passes -1 while the two change places).
 */
const ABOVE = '(follow.liveSlot - item.slot - 1 - var(--apart))';

/** Whether a row is the first of the others and under the play, which is first then: no row is over it. */
const BEHIND = '(index == 0 and follow.scrolled < 1 and follow.liveSlot < item.slot)';

/** How far a row is from where the one row is shown: over the play, or behind a play that is first. */
const OFF = `(${ABOVE} + (${BEHIND} ? 2 + var(--apart) : 0))`;

/** A name of 15 wide letters still ends before the gap. */
const RIVAL = { room: 208, minShrink: 0.3 } as const;

const ARROW = { x: 172, y: 26, width: 22, height: 18 } as const;

function neighbour(tokens: SetTokens): StyleNode {
  const up = (above: number, below: number): string => `${BEHIND} ? ${below} : ${above}`;
  return {
    type: 'repeat',
    id: 'rows',
    each: 'follow.rows',
    max: 4,
    item: {
      type: 'group',
      id: 'row',
      visible: `not item.live and abs(${OFF}) < 1`,
      opacity: `1 - abs(${OFF})`,
      y: `-40 * ${OFF}`,
      children: [
        {
          type: 'group',
          id: 'gap-part',
          visible: KNOWN,
          children: [
            {
              type: 'polygon',
              id: 'arrow',
              x: ARROW.x,
              y: ARROW.y,
              points: [
                [0, up(ARROW.height, 0)],
                [ARROW.width, up(ARROW.height, 0)],
                [ARROW.width / 2, up(0, ARROW.height)],
              ],
              fill: inkText(tokens),
            },
            {
              type: 'group',
              id: 'gap-fit',
              x: 204,
              height: HEIGHT,
              hug: true,
              fitWidth: 113,
              origin: [0, '60%'],
              layout: { direction: 'row', gap: 2 },
              children: [
                onBaseline(
                  setText(tokens, {
                    id: 'gap',
                    text: GAP_TEXT,
                    y: 49,
                    size: 40,
                    weight: tokens.numberWeight,
                    tabular: true,
                  }),
                ),
                onBaseline(
                  setText(tokens, {
                    id: 'gap-unit',
                    visible: 'var(--byPp)',
                    text: tokens.units.pp,
                    y: 49,
                    size: 28,
                    weight: tokens.numberWeight,
                    colour: inkMuted(tokens),
                  }),
                ),
              ],
            },
          ],
        },
        onBaseline(
          setText(tokens, {
            id: 'rival',
            text: NAME_TEXT,
            x: 533,
            y: 48,
            align: 'right',
            font: 'theme.body',
            size: 34,
            weight: 700,
            colour: tokens.palette.neutral,
            maxWidth: RIVAL.room,
            shrink: 'both',
            minShrink: RIVAL.minShrink,
          }),
        ),
      ],
    },
  };
}

/** The bar along the lower edge: the play's value as a share of the next place's. */
function progress(tokens: SetTokens, height: number): StyleNode[] {
  return [
    {
      type: 'rect',
      id: 'track',
      y: HEIGHT - height,
      width: WIDTH,
      height,
      fill: tokens.palette.track,
    },
    {
      type: 'repeat',
      id: 'bars',
      each: 'follow.rows',
      max: 4,
      item: {
        type: 'rect',
        id: 'bar',
        visible: `not item.live and abs(${OFF}) < 1 and ${KNOWN}`,
        opacity: `1 - abs(${OFF})`,
        y: HEIGHT - height,
        width: `${WIDTH} * clamp(var(--you) / max(1, ${VALUE}), 0, 1)`,
        height,
        fill: 'theme.accent',
      },
    },
  ];
}

/** A flash of the strip while the play and a row change places. */
const FLASH: StyleNode = {
  type: 'repeat',
  id: 'flashes',
  each: 'follow.rows',
  max: 4,
  item: {
    type: 'rect',
    id: 'flash',
    visible: `not item.live and ${ABOVE} < 0 and ${ABOVE} > -2`,
    opacity: `0.55 * (1 - abs(${ABOVE} + 1))`,
    width: WIDTH,
    height: HEIGHT,
    fill: 'theme.accent',
  },
};

export function verticalRank(tokens: SetTokens, shape: VerticalPlain): StylePackManifest {
  return setManifest(
    tokens,
    'leaderboard',
    {
      description:
        'The place of the play on the leaderboard, how far the next place is and who holds it.',
      ...verticalPlace('leaderboard'),
      params: [ORDER_PARAM, SIZE_PARAM],
      follow: { rows: 3, anchor: 'bottom', duration: 400 },
      vars: {
        byPp: BOARD_VARS.byPp,
        glide: PP_GLIDE,
        you: 'var(--byPp) ? var(--glide) : score',
        // The break before a play whose place is not known.
        apart: 'follow.gap.slot == null ? 0 : follow.liveSlot - follow.gap.slot',
      },
      root: boardRoot([
        { type: 'rect', id: 'plate', width: WIDTH, height: HEIGHT, fill: 'theme.surface' },
        FLASH,
        {
          type: 'group',
          id: 'strip',
          width: WIDTH,
          height: HEIGHT,
          clip: true,
          children: [
            {
              type: 'repeat',
              id: 'place',
              each: 'slice(follow.rows, -1, 200)',
              max: 1,
              item: onBaseline(
                setText(tokens, {
                  id: 'rank',
                  text: "{item.rank == null ? '—' : '#' + item.rank.text}",
                  x: 22,
                  y: 50,
                  size: 48,
                  weight: 800,
                  colour: 'theme.accent',
                  maxWidth: 118,
                  shrink: 'both',
                }),
              ),
            },
            {
              type: 'rect',
              id: 'divider',
              visible: 'follow.height > 1',
              x: 152,
              y: 16,
              width: 2,
              height: 40,
              fill: tokens.palette.divider,
            },
            neighbour(tokens),
          ],
        },
        ...progress(tokens, shape.rule),
      ]),
    },
    { id: 'vertical', name: 'Rank strip' },
  );
}
