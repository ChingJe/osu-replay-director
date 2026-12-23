/**
 * Type and thin lines on no plate: the title and the difficulty over a line that the star rating
 * breaks, the player under it, the combo and the pp at either side under lines of their own.
 */

import type { StyleNode } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalLines } from '../variant-token-types.ts';
import { counterNumber, counterSecond } from './counters.ts';
import type { VerticalCounter, VerticalDrawing } from './drawing.ts';
import { fittedRow } from './geometry.ts';
import type { VerticalBoxes } from './geometry.ts';
import {
  GAP_KNOWN,
  gapTexts,
  nextRow,
  ownPlace,
  rankArrow,
  rankFlash,
  rankProgress,
  rivalName,
} from './rank-parts.ts';
import {
  STARS_SHOWN,
  globalRank,
  playerMods,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songStars,
  songTitle,
} from './top-parts.ts';

const BOXES = {
  mapInfo: { x: 120, y: 204, width: 840, height: 104 },
  playerInfo: { x: 120, y: 309, width: 840, height: 78 },
  combo: { x: 120, y: 1361, width: 410, height: 146 },
  pp: { x: 550, y: 1361, width: 410, height: 146 },
  leaderboard: { x: 120, y: 1513, width: 560, height: 84 },
} as const satisfies VerticalBoxes;

const INK = 'var(--ink)';

/** The set's writing, heavier than on a horizontal video and with an edge. */
function edged(tokens: SetTokens, { edge, edgeColour }: VerticalLines): SetTokens {
  return {
    ...tokens,
    outline: { width: edge, colour: edgeColour },
    numberWeight: 400,
    primaryWeight: 300,
  };
}

/** A line of `height` px with the edge round it. */
function line(
  shape: VerticalLines,
  id: string,
  at: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  fill: string = INK,
): StyleNode[] {
  const by = shape.edge - 1;
  return [
    {
      type: 'rect',
      id: `${id}-edge`,
      x: at.x,
      y: at.y - by,
      width: at.width,
      height: at.height + 2 * by,
      fill: shape.edgeColour,
    },
    { type: 'rect', id, ...at, fill },
  ];
}

/** Room for the ends of slanted letters, which lean out of the width they are measured with. */
const slanted = (text: StyleNode): StyleNode => ({ ...text, bleed: 16 });

function song(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.mapInfo;
  return [
    slanted(songTitle(tokens, { x: 4, y: 52, size: 56, weight: 500, room: 510, floor: 0.62 })),
    {
      ...songDifficulty(tokens, {
        x: width - 4,
        y: 52,
        align: 'right',
        size: 30,
        weight: 500,
        colour: INK,
        room: 296,
        floor: 0.94,
        bare: true,
      }),
      uppercase: 'theme.uppercase',
      letterSpacing: 2,
    },
    {
      ...fittedRow({
        id: 'rating',
        fitId: 'rating-fit',
        width,
        height,
        room: 160,
        gap: 6,
        align: 'center',
        keeps: '80%',
        children: [
          {
            type: 'group',
            id: 'star-part',
            width: 34,
            height,
            children: [songStar(16, 84, 15, 'var(--accent)')],
          },
          songStars(tokens, { x: 0, y: 96, size: 36 }),
        ],
      }),
      visible: STARS_SHOWN,
    },
  ];
}

const PICTURE = 68;
const MOD = { width: 56, height: 38, gap: 8 } as const;

function player(tokens: SetTokens, shape: VerticalLines): StyleNode[] {
  const { width, height } = BOXES.playerInfo;
  const right = 390;
  const frame = (id: string, stroke: number, colour: string): StyleNode => ({
    type: 'rect',
    id,
    width: MOD.width,
    height: MOD.height,
    stroke: { width: stroke, colour, align: 'inside' },
  });
  return [
    playerPicture(tokens, {
      x: 5,
      y: 5,
      side: PICTURE,
      radius: 0,
      initial: { size: 40, weight: 300 },
      edge: 4,
    }),
    slanted(
      playerName(tokens, {
        x: '(var(--avatar) ? 92 : 4)',
        y: 55,
        size: 48,
        weight: 500,
        room: `${width - right - 20} - (var(--avatar) ? 92 : 4)`,
      }),
    ),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      x: width - right,
      width: right - 4,
      height,
      room: right - 8,
      gap: 20,
      align: 'end',
      keeps: '50%',
      children: [
        {
          type: 'group',
          id: 'mods-part',
          visible: 'var(--showMods) and (length(play.modList) ?? 0) > 0',
          hug: true,
          height,
          children: [
            {
              ...playerMods(tokens, {
                ...MOD,
                size: 28,
                weight: 500,
                ink: INK,
                plate: {
                  type: 'group',
                  children: [
                    frame('mod-edge', shape.edge + 2, shape.edgeColour),
                    frame('mod-line', 2, INK),
                  ],
                },
              }),
              y: (height - MOD.height) / 2,
            },
          ],
        },
        globalRank(tokens, {
          height,
          y: 51,
          size: 36,
          globe: { radius: 13, line: 3, gap: 9 },
          edge: { width: shape.edge - 1, colour: shape.edgeColour },
        }),
      ],
    }),
  ];
}

/** The second number under a line, and the large one under it, both at the counter's outer side. */
function counter(tokens: SetTokens, shape: VerticalLines, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const align = spec.side === 'left' ? {} : ({ align: 'end' } as const);
  const digits = spec.side === 'left' ? 'close' : 'end';
  const { value, unit } = counterNumber(tokens, spec, {
    y: `${spec.second} ? 130 : 112`,
    size: 100,
    unitSize: 52,
    unitInk: INK,
    digits,
  });
  const second = counterSecond(tokens, spec, {
    y: 35,
    size: 32,
    labelSize: 28,
    labelInk: INK,
    digits,
  });
  const row = { x: 4, width: width - 8, height, room: width - 12, ...align };
  return [
    ...line(shape, 'rule', { x: 0, y: 3, width, height: 2 }),
    {
      ...fittedRow({
        ...row,
        id: 'second',
        fitId: 'second-fit',
        gap: 12,
        keeps: '25%',
        children: [second.label, second.value],
      }),
      visible: spec.second,
    },
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: [spec.side === 'left' ? 0 : '100%', '70%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          ...row,
          id: 'main-line',
          fitId: 'main-fit',
          room: width - 50,
          gap: 8,
          keeps: '70%',
          children: [value, unit],
        }),
      ],
    },
  ];
}

/** The place in the accent, the gap and who holds the next place in a row over a thin bar. */
function rank(tokens: SetTokens, shape: VerticalLines): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const gap = gapTexts(tokens, { y: 50, size: 44, unitSize: 30 });
  const bar = { x: 0, y: 74, width, height: 4 };
  const [track] = line(shape, 'track', bar);
  return [
    ownPlace(tokens, {
      x: 4,
      y: 52,
      size: 62,
      weight: 500,
      colour: 'theme.accent',
      room: 128,
      bleed: 16,
    }),
    {
      type: 'group',
      id: 'strip',
      width,
      height: 66,
      clip: true,
      children: [
        nextRow(44, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(tokens, { x: 154, y: 25, width: 24, height: 20 }, 'theme.accent'),
              {
                type: 'group',
                id: 'gap-fit',
                x: 190,
                height,
                hug: true,
                fitWidth: 140,
                origin: [0, '55%'],
                layout: { direction: 'row', gap: 4 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          slanted(
            rivalName(tokens, {
              x: width - 6,
              y: 50,
              align: 'right',
              size: 40,
              weight: 500,
              room: 206,
            }),
          ),
        ]),
      ],
    },
    track!,
    ...rankProgress(bar, `alpha(${INK}, 0.45)`),
    rankFlash({ type: 'rect', ...bar, y: 70, height: 12, fill: 'theme.accent' }, 1),
  ];
}

export function linesDrawing(shape: VerticalLines): VerticalDrawing {
  const on = (tokens: SetTokens): SetTokens => edged(tokens, shape);
  return {
    boxes: BOXES,
    describes: {
      mapInfo:
        'The title of the song in italics and the name of the difficulty, the star rating centred under them.',
      playerInfo:
        'The profile picture and the name in italics, the mods and the global rank at the other side.',
      combo:
        'The combo in large light figures under a thin rule, the highest combo so far over it.',
      pp: 'The pp so far in large light figures under a thin rule, the pp as a full combo from here on over it.',
      leaderboard:
        'The place of the play on the leaderboard in italics, how far the next place is and who holds it, over a thin bar.',
    },
    song: (tokens) => song(on(tokens)),
    player: (tokens) => player(on(tokens), shape),
    counter: (tokens, spec) => counter(on(tokens), shape, spec),
    rank: (tokens) => rank(on(tokens), shape),
  };
}
