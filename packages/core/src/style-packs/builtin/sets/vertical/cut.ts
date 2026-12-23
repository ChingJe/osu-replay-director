/** Plates with cut corners round a picture in the middle, a raised foot under the counters. */

import type { StyleNode } from '../../../types.ts';
import {
  CUT_COLOURS,
  CUT_INSET,
  CUT_ON_ACCENT,
  CUT_STROKE,
  cutEdge,
  cutPlate,
  cutPoints,
  diamondMark,
} from '../../cut-draw.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalCut } from '../variant-token-types.ts';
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
  mapInfo: { x: 120, y: 210, width: 346, height: 132 },
  playerInfo: { x: 468, y: 204, width: 492, height: 144 },
  combo: { x: 120, y: 1395, width: 415, height: 120 },
  pp: { x: 545, y: 1395, width: 415, height: 120 },
  leaderboard: { x: 392, y: 1525, width: 568, height: 75 },
} as const satisfies VerticalBoxes;

/** The two plates either side of the picture, the health bar between them. */
const ROWS = { width: 346, height: 50, second: 82, margin: 16 } as const;

function rowPlate(id: string, shape: VerticalCut, side: 'left' | 'right', y: number): StyleNode[] {
  const { width, height } = ROWS;
  return [
    cutPlate(id, {
      y,
      width,
      height,
      cut: shape.cut,
      corners: side === 'left' ? 'tl bl' : 'tr br',
      fill: 'theme.surface',
    }),
    ...(side === 'left' ? [cutEdge(`${id}-edge`, { y, cut: shape.cut })] : []),
  ];
}

/** The title over the bar, the star rating and the name of the difficulty under it. */
function song(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { margin, second, height } = ROWS;
  const room = ROWS.width - 2 * margin;
  const star = { side: 26, numberX: 33, size: 31, gap: 10 } as const;
  const starsWidth = `(${STARS_SHOWN} ? ${star.numberX + star.gap} + ${starsRoom(star.size, 0.5)} : 0)`;
  const baseline = second + 36;
  const difficulty = "(var(--difficulty) and (beatmap.version ?? '') != '')";
  return [
    ...rowPlate('title-plate', shape, 'left', 0),
    songTitle(tokens, { x: margin, y: 38, size: 37, weight: 700, room, floor: 0.76 }),
    {
      type: 'group',
      id: 'line',
      visible: `(${STARS_SHOWN}) or ${difficulty}`,
      children: [
        ...rowPlate('line-plate', shape, 'left', second),
        {
          type: 'group',
          id: 'line-row',
          x: margin,
          height,
          layout: { direction: 'row', gap: star.gap },
          children: [
            {
              type: 'group',
              id: 'rating',
              visible: STARS_SHOWN,
              hug: true,
              children: [
                ...diamondMark('star', {
                  side: star.side,
                  fill: 'var(--accent)',
                  ring: 'theme.surface',
                  y: second + (height - star.side) / 2,
                }),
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
            },
            songDifficulty(tokens, {
              x: 0,
              y: baseline,
              size: 30,
              weight: 500,
              colour: CUT_COLOURS.light,
              room: `${room} - ${starsWidth}`,
              floor: 0.93,
              bare: true,
            }),
          ],
        },
      ],
    },
  ];
}

const FRAME = { x: 6, y: 6, side: 132, pad: 6, cut: 18 } as const;
const MOD = { width: 52, height: 36, gap: 4 } as const;

/** The picture in a cut frame, and right of it the name over the bar, the mods and the rank under it. */
function player(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { x, y, side, pad, cut } = FRAME;
  const { width, height, second, margin } = ROWS;
  const room = width - 2 * margin;
  const top = BOXES.mapInfo.y - BOXES.playerInfo.y;
  const mods = 'var(--showMods) and (length(play.modList) ?? 0) > 0';
  const rank = 'var(--ranks) and player.globalRank != null';
  return [
    {
      type: 'group',
      id: 'frame-group',
      visible: 'var(--avatar)',
      children: [
        cutPlate('frame', { x, y, width: side, height: side, cut, fill: 'theme.surface' }),
      ],
    },
    playerPicture(tokens, {
      x: x + pad,
      y: y + pad,
      side: side - 2 * pad,
      radius: 0,
      initial: { size: 62, weight: 800 },
      edge: 6,
    }),
    { ...cutEdge('frame-edge', { x, y, cut }), visible: 'var(--avatar)' },
    {
      type: 'group',
      id: 'texts',
      x: BOXES.playerInfo.width - width,
      y: top,
      children: [
        {
          type: 'group',
          id: 'name-part',
          visible: 'var(--name) and player.name != null',
          children: [
            ...rowPlate('name-plate', shape, 'right', 0),
            playerName(tokens, {
              x: width - margin,
              y: 38,
              align: 'right',
              size: 37,
              weight: 700,
              room,
            }),
          ],
        },
        {
          type: 'group',
          id: 'line-part',
          visible: `(${mods}) or (${rank})`,
          children: [
            ...rowPlate('line-plate', shape, 'right', second),
            fittedRow({
              id: 'line',
              fitId: 'line-fit',
              x: margin,
              y: second + (height - MOD.height) / 2,
              width: room,
              height: MOD.height,
              room,
              gap: 16,
              align: 'end',
              keeps: '50%',
              children: [
                playerMods(tokens, {
                  ...MOD,
                  size: 28,
                  weight: 700,
                  ink: CUT_COLOURS.light,
                  plate: cutPlate('mod-plate', {
                    width: MOD.width,
                    height: MOD.height,
                    cut: 9,
                    fill: CUT_COLOURS.raised,
                  }),
                }),
                globalRank(tokens, {
                  height: MOD.height,
                  y: 29,
                  size: 31,
                  globe: { radius: 11.5, line: 4, gap: 8 },
                }),
              ],
            }),
          ],
        },
      ],
    },
  ];
}

const FOOT = 37;

/** A number with its unit, and what it is held against on the raised foot of the plate. */
function counter(tokens: SetTokens, shape: VerticalCut, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const { counterCut: cut } = shape;
  const corners = spec.side === 'left' ? 'tl bl' : 'tr br';
  const { value, unit } = counterNumber(tokens, spec, {
    y: `${spec.second} ? 72 : 89`,
    size: 82,
    unitSize: 40,
  });
  const second = counterSecond(tokens, spec, { y: height - 9, size: 31, labelSize: 28 });
  const footTop = height - FOOT;
  const foot = cutPoints(width, height, cut, corners, CUT_INSET).filter(
    ([, y]) => typeof y === 'number' && y > footTop,
  );
  return [
    {
      ...cutPlate('plate', { width, height, cut, corners, fill: 'theme.surface' }),
      ...(spec.flash === undefined ? {} : { animations: [spec.flash] }),
    },
    {
      type: 'polygon',
      id: 'foot',
      visible: spec.second,
      points: [[CUT_INSET, footTop], [width - CUT_INSET, footTop], ...foot],
      fill: CUT_COLOURS.raised,
      stroke: { width: CUT_STROKE, colour: CUT_COLOURS.outline, join: 'miter' },
    },
    ...(spec.side === 'left' ? [cutEdge('plate-edge', { cut })] : []),
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: ['50%', '40%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width,
          height,
          room: width - 2 * cut - 20,
          gap: 4,
          align: 'center',
          keeps: '40%',
          children: [{ ...value, align: 'right' }, unit],
        }),
      ],
    },
    {
      ...fittedRow({
        id: 'second-line',
        fitId: 'second-fit',
        width,
        height,
        room: width - 2 * cut - 20,
        gap: 12,
        align: 'center',
        keeps: '85%',
        children: [second.label, { ...second.value, colour: CUT_COLOURS.light }],
      }),
      visible: spec.second,
    },
  ];
}

/** The place on a facet of the accent, the gap and who holds the next place, over the bar. */
function rank(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const { cut } = shape;
  const place = { top: 142, bottom: 118 } as const;
  const baseline = 45;
  const bar = { x: 146, y: 59, height: 7 } as const;
  const gap = gapTexts(tokens, { y: baseline, size: 38, unitSize: 28 });
  return [
    cutPlate('plate', { width, height, cut, fill: 'theme.surface' }),
    rankFlash({ type: 'polygon', points: cutPoints(width, height, cut), fill: 'theme.accent' }),
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      clip: true,
      children: [
        nextRow(40, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(
                tokens,
                { x: 156, y: baseline - 23, width: 22, height: 18 },
                'theme.accent',
              ),
              {
                type: 'group',
                id: 'gap-fit',
                x: 188,
                height,
                hug: true,
                fitWidth: 122,
                origin: [0, '58%'],
                layout: { direction: 'row', gap: 2 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          {
            ...rivalName(tokens, {
              x: width - 20,
              y: baseline - 1,
              align: 'right',
              size: 33,
              weight: 500,
              room: 212,
            }),
            colour: CUT_COLOURS.light,
          },
        ]),
        {
          type: 'polygon',
          id: 'place-facet',
          points: [
            [0, cut],
            [cut, 0],
            [place.top, 0],
            [place.bottom, height],
            [0, height],
          ],
          fill: 'theme.accent',
        },
        ownPlace(tokens, {
          x: 66,
          y: 54,
          align: 'center',
          size: 46,
          weight: 700,
          colour: CUT_ON_ACCENT,
          room: 104,
        }),
      ],
    },
    ...rankProgress(
      { x: bar.x, y: bar.y, width: width - bar.x - 24, height: bar.height },
      CUT_COLOURS.raised,
    ),
  ];
}

export function cutDrawing(shape: VerticalCut): VerticalDrawing {
  return {
    boxes: BOXES,
    describes: {
      mapInfo:
        'The title of the song on a cut plate, its star rating and the name of the difficulty on another under it.',
      playerInfo:
        'A profile picture in a cut frame, the name, the mods and the global rank on cut plates beside it.',
      combo: 'The combo on a cut plate, the highest combo so far on its raised foot.',
      pp: 'The pp so far on a cut plate, the pp as a full combo from here on on its raised foot.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it, on a cut plate.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
  };
}
