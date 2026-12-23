/** Leaning plates with a rule along the top; the song and the player stand on none. */

import type { StyleNode } from '../../../types.ts';
import { starPoints } from '../../shared.ts';
import { platePalette, setText, slantedPlate } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalPlain } from '../variant-token-types.ts';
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
  mapInfo: { x: 120, y: 212, width: 350, height: 108 },
  playerInfo: { x: 470, y: 202, width: 490, height: 140 },
  combo: { x: 120, y: 1361, width: 415, height: 136 },
  pp: { x: 545, y: 1361, width: 415, height: 136 },
  leaderboard: { x: 405, y: 1507, width: 555, height: 76 },
} as const satisfies VerticalBoxes;

const STAR = { radius: 14, numberX: 34, size: 32, gap: 10 } as const;
const STARS_WIDTH = `(${STARS_SHOWN} ? ${STAR.numberX + STAR.gap} + ${starsRoom(STAR.size, 0.6)} : 0)`;

/** The title over the star rating and the name of the difficulty. */
function song(tokens: SetTokens): StyleNode[] {
  const room = BOXES.mapInfo.width - 4;
  return [
    songTitle(tokens, { y: 46, size: 44, weight: 800, room, floor: 0.68 }),
    {
      type: 'group',
      id: 'line',
      height: BOXES.mapInfo.height,
      layout: { direction: 'row', gap: STAR.gap },
      children: [
        {
          type: 'group',
          id: 'rating',
          visible: STARS_SHOWN,
          hug: true,
          children: [
            {
              type: 'polygon',
              id: 'star',
              x: STAR.radius,
              y: 84,
              points: starPoints(STAR.radius),
              fill: 'var(--accent)',
            },
            onBaseline(
              setText(tokens, {
                id: 'stars',
                text: '{beatmap.stars.text}',
                x: STAR.numberX,
                y: 95,
                size: STAR.size,
                weight: tokens.numberWeight,
              }),
            ),
          ],
        },
        songDifficulty(tokens, {
          x: 0,
          y: 95,
          size: 29,
          weight: 700,
          colour: tokens.palette.neutral,
          room: `${room} - ${STARS_WIDTH}`,
          floor: 0.97,
        }),
      ],
    },
  ];
}

const PICTURE = { x: 12, y: 10, side: 116 } as const;
const MOD = { width: 48, height: 34, gap: 4 } as const;

/** The picture, and right of it the name over the mods and the global rank. */
function player(tokens: SetTokens, shape: VerticalPlain): StyleNode[] {
  const { width } = BOXES.playerInfo;
  /** The room right of the picture, and all of it without one. */
  const beside = `(var(--avatar) ? 346 : ${width - PICTURE.x})`;
  return [
    playerPicture(tokens, {
      ...PICTURE,
      radius: shape.pictureRadius,
      initial: { size: 62, weight: 900 },
      edge: 6,
    }),
    playerName(tokens, {
      x: width,
      y: PICTURE.y + 46,
      align: 'right',
      size: 44,
      weight: 700,
      room: beside,
    }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      y: PICTURE.y + 67,
      width,
      height: MOD.height,
      room: beside,
      gap: 18,
      align: 'end',
      keeps: '50%',
      children: [
        playerMods(tokens, {
          ...MOD,
          size: 28,
          weight: 800,
          plate: {
            type: 'rect',
            width: MOD.width,
            height: MOD.height,
            radius: shape.modRadius,
            fill: platePalette(tokens).raised,
          },
        }),
        globalRank(tokens, {
          height: MOD.height,
          y: 28,
          size: 32,
          globe: { radius: 11.5, line: 4, gap: 8.5 },
        }),
      ],
    }),
  ];
}

/** The baselines of the number: above a second line, and alone in the middle of the plate. */
const BASELINE = { above: 88, alone: 103 } as const;

/** A number with its unit over a small second line, on a plate that leans to the centre. */
function counter(tokens: SetTokens, shape: VerticalPlain, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const { value, unit } = counterNumber(tokens, spec, {
    y: `${spec.second} ? ${BASELINE.above} : ${BASELINE.alone}`,
    size: 88,
    unitSize: 44,
  });
  const second = counterSecond(tokens, spec, { y: 121, size: 32, labelSize: 28 });
  return [
    slantedPlate(tokens, {
      id: 'plate',
      side: spec.side,
      width,
      height,
      fill: 'theme.surface',
      lean: shape.lean,
    }),
    {
      type: 'rect',
      id: 'rule',
      x: spec.side === 'left' ? shape.lean : 0,
      width: width - shape.lean,
      height: shape.rule,
      fill: 'theme.accent',
    },
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: ['50%', '45%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width,
          height,
          room: 318,
          gap: 4,
          align: 'center',
          keeps: '45%',
          children: [value, unit],
        }),
      ],
    },
    {
      ...fittedRow({
        id: 'second-line',
        fitId: 'second-fit',
        width,
        height,
        room: 340,
        gap: 10,
        align: 'center',
        keeps: '85%',
        children: [second.label, second.value],
      }),
      visible: spec.second,
    },
  ];
}

/** The place, the gap and who holds the next place in a row over the bar. */
function rank(tokens: SetTokens, shape: VerticalPlain): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const gap = gapTexts(tokens, { y: 49, size: 40, unitSize: 28 });
  return [
    { type: 'rect', id: 'plate', width, height, fill: 'theme.surface' },
    rankFlash({ type: 'rect', width, height, fill: 'theme.accent' }),
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      clip: true,
      children: [
        ownPlace(tokens, {
          x: 22,
          y: 50,
          size: 48,
          weight: 800,
          colour: 'theme.accent',
          room: 118,
        }),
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
        nextRow(40, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(tokens, { x: 172, y: 26, width: 22, height: 18 }),
              {
                type: 'group',
                id: 'gap-fit',
                x: 204,
                height,
                hug: true,
                fitWidth: 113,
                origin: [0, '60%'],
                layout: { direction: 'row', gap: 2 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          rivalName(tokens, { x: 533, y: 48, align: 'right', size: 34, weight: 700, room: 208 }),
        ]),
      ],
    },
    ...rankProgress({ y: height - shape.rule, width, height: shape.rule }, tokens.palette.track),
  ];
}

export function plainDrawing(shape: VerticalPlain): VerticalDrawing {
  return {
    boxes: BOXES,
    describes: {
      mapInfo: 'The title of the song over its star rating and the name of the difficulty.',
      playerInfo: 'A square profile picture with the name, the mods and the global rank beside it.',
      combo: 'The combo on a leaning plate, the highest combo so far under it.',
      pp: 'The pp so far on a leaning plate, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it.',
    },
    song,
    player: (tokens) => player(tokens, shape),
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
  };
}
