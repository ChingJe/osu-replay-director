/** Figures in corner brackets straight on the picture, every text and mark in a dark edge. */

import type { StyleNode } from '../../../types.ts';
import { edged, insetBrackets } from '../../edge-draw.ts';
import { starPoints } from '../../shared.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalBracket } from '../variant-token-types.ts';
import { counterNumber, counterSecond } from './counters.ts';
import type { VerticalCounter, VerticalDrawing } from './drawing.ts';
import { fittedRow, onBaseline } from './geometry.ts';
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
  songTitle,
  starsRoom,
} from './top-parts.ts';

const BOXES = {
  mapInfo: { x: 120, y: 212, width: 396, height: 120 },
  playerInfo: { x: 520, y: 202, width: 450, height: 140 },
  combo: { x: 120, y: 1395, width: 410, height: 120 },
  pp: { x: 550, y: 1395, width: 410, height: 120 },
  leaderboard: { x: 392, y: 1525, width: 568, height: 75 },
} as const satisfies VerticalBoxes;

function frame(shape: VerticalBracket, box: { width: number; height: number }): StyleNode[] {
  const { arm, stroke, edge } = shape;
  return edged(insetBrackets('frame', { width: box.width, height: box.height, arm, stroke }), edge);
}

function song(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { width } = BOXES.mapInfo;
  const margin = 16;
  const room = width - 2 * margin;
  const star = { radius: 14, numberX: 34, size: 31, gap: 2 } as const;
  const starsWidth = `(${STARS_SHOWN} ? ${star.numberX + star.gap} + ${starsRoom(star.size, 0.6)} : 0)`;
  const baseline = 98;
  return [
    ...frame(shape, BOXES.mapInfo),
    ...[
      songTitle(tokens, { x: margin, y: 52, size: 42, weight: 700, room, floor: 0.68 }),
      {
        type: 'group',
        id: 'rating',
        visible: STARS_SHOWN,
        x: margin,
        children: [
          {
            type: 'polygon',
            id: 'star',
            x: star.radius,
            y: baseline - 11,
            points: starPoints(star.radius),
            fill: 'var(--accent)',
          },
          onBaseline(
            setText(tokens, {
              id: 'stars',
              text: '{beatmap.stars.text}',
              x: star.numberX,
              y: baseline,
              size: star.size,
              weight: tokens.numberWeight,
            }),
          ),
        ],
      } satisfies StyleNode,
      songDifficulty(tokens, {
        x: `${margin} + ${starsWidth}`,
        y: baseline,
        size: 30,
        weight: 500,
        colour: 'theme.text',
        room: `${room} - ${starsWidth}`,
        floor: 0.93,
        bare: true,
      }),
    ].flatMap((node) => edged(node, shape.edge)),
  ];
}

/** The brackets round the picture; the picture turns inside them when it shakes. */
const PICTURE = { x: 320, y: 10, frame: 120, reach: 8 } as const;
const MOD = { width: 48, height: 36, gap: 4 } as const;

/** The picture in brackets at the right, and left of it the name over the mods and the global rank. */
function player(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { stroke, edge } = shape;
  const { x, y, reach } = PICTURE;
  const side = PICTURE.frame - 2 * reach;
  const right = `(var(--avatar) ? ${x - 12} : ${x + PICTURE.frame})`;
  const line = fittedRow({
    id: 'line',
    fitId: 'line-fit',
    y: y + 68,
    width: x + PICTURE.frame,
    height: MOD.height,
    room: `${right} - 6`,
    gap: 10,
    align: 'end',
    keeps: '50%',
    children: [
      playerMods(tokens, {
        ...MOD,
        size: 28,
        weight: 700,
        ink: 'theme.accent',
        plate: {
          type: 'group',
          children: [insetBrackets('mod-frame', { ...MOD, arm: 9, stroke: 2 })],
        },
      }),
      globalRank(tokens, {
        height: MOD.height,
        y: 29,
        size: 29,
        globe: { radius: 10.5, line: 4, gap: 6 },
      }),
    ],
  });
  return [
    playerPicture(tokens, {
      x: x + reach,
      y: y + reach,
      side,
      radius: 0,
      initial: { size: 58, weight: 700 },
      edge: 6,
    }),
    {
      type: 'group',
      id: 'picture-frame',
      visible: 'var(--avatar)',
      children: edged(
        insetBrackets('picture-brackets', {
          x,
          y,
          width: PICTURE.frame,
          height: PICTURE.frame,
          arm: 30,
          stroke: stroke + 1,
        }),
        edge,
      ),
    },
    ...edged(
      playerName(tokens, {
        x: right,
        y: y + 46,
        align: 'right',
        size: 40,
        weight: 700,
        room: `(${right} - 4)`,
      }),
      edge,
    ),
    {
      type: 'group',
      id: 'line-place',
      x: `${right} - ${x + PICTURE.frame}`,
      children: edged(line, edge),
    },
  ];
}

/** A number with its unit over what it is held against, both at the outer side of the brackets. */
function counter(tokens: SetTokens, shape: VerticalBracket, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const margin = 28;
  const room = width - 2 * margin;
  const at = {
    x: margin,
    width: room,
    height,
    room,
    ...(spec.side === 'left' ? {} : { align: 'end' as const }),
  } as const;
  const { value, unit } = counterNumber(tokens, spec, {
    y: `${spec.second} ? 71 : 87`,
    size: 78,
    unitSize: 40,
  });
  const second = counterSecond(tokens, spec, { y: 106, size: 31, labelSize: 28 });
  return [
    ...frame(shape, BOXES.combo),
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: [spec.side === 'left' ? 0 : '100%', '50%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: edged(
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          ...at,
          gap: 4,
          keeps: '50%',
          children: [value, unit],
        }),
        shape.edge,
      ),
    },
    ...edged(
      {
        ...fittedRow({
          id: 'second-line',
          fitId: 'second-fit',
          ...at,
          gap: 12,
          keeps: '85%',
          children: [second.label, { ...second.value, colour: 'theme.text' }],
        }),
        visible: spec.second,
      },
      shape.edge,
    ),
  ];
}

const SCALE = { x: 20, ticks: 41, every: 10, long: 10, short: 5, base: 64, band: 4 } as const;

/** The place, the gap and who holds the next place, over a scale as long as the next place's value. */
function rank(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const { edge } = shape;
  const long = width - 2 * SCALE.x;
  const pitch = (long - 2) / (SCALE.ticks - 1);
  const tick = `(mod(index, ${SCALE.every}) == 0 ? ${SCALE.long} : ${SCALE.short})`;
  const baseline = 43;
  const gap = gapTexts(tokens, { y: baseline, size: 37, unitSize: 28 });
  const ticks = (id: string, by: number, fill: string): StyleNode => ({
    type: 'repeat',
    id,
    count: SCALE.ticks,
    max: SCALE.ticks,
    item: {
      type: 'rect',
      id: `${id}-tick`,
      x: `${SCALE.x - by} + index * ${pitch}`,
      y: `${SCALE.base - by} - ${tick}`,
      width: 2 + 2 * by,
      height: `${tick} + ${by}`,
      fill,
    },
  });
  return [
    rankFlash({ type: 'rect', width, height, fill: 'theme.accent' }, 0.4),
    ...frame(shape, BOXES.leaderboard),
    {
      type: 'group',
      id: 'strip',
      width,
      height: SCALE.base - SCALE.long,
      clip: true,
      children: [
        ownPlace(tokens, {
          x: SCALE.x,
          y: baseline + 1,
          size: 42,
          weight: 700,
          colour: 'theme.accent',
          room: 112,
        }),
        nextRow(40, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(
                tokens,
                { x: 146, y: baseline - 22, width: 22, height: 18 },
                'theme.accent',
              ),
              {
                type: 'group',
                id: 'gap-fit',
                x: 178,
                height,
                hug: true,
                fitWidth: 136,
                origin: [0, '58%'],
                layout: { direction: 'row', gap: 2 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          {
            ...rivalName(tokens, {
              x: width - SCALE.x,
              y: baseline,
              align: 'right',
              size: 32,
              weight: 600,
              room: 216,
            }),
            colour: 'theme.text',
          },
        ]),
      ].flatMap((node) => edged(node, edge)),
    },
    ticks('ticks-edge', 1, edge),
    ticks('ticks', 0, 'theme.muted'),
    ...rankProgress(
      { x: SCALE.x, y: SCALE.base, width: long, height: SCALE.band },
      `alpha(${edge}, 0.75)`,
    ),
  ];
}

export function bracketDrawing(shape: VerticalBracket): VerticalDrawing {
  return {
    boxes: BOXES,
    describes: {
      mapInfo:
        'The title of the song in brackets, over its star rating and the name of the difficulty.',
      playerInfo:
        'A profile picture in brackets with the name, the mods and the global rank beside it.',
      combo: 'The combo in brackets, the highest combo so far under it.',
      pp: 'The pp so far in brackets, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it, over a scale.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
  };
}
