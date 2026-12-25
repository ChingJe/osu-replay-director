import type { StyleNode } from '../../../types.ts';
import { edged, insetBrackets } from '../../edge-draw.ts';
import { rect } from '../../paper-draw.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import { VISOR_INKS } from '../../visor-inks.ts';
import { ACCENT } from '../expr.ts';
import { avatar, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { KIND_COLOUR } from '../parts/judgements.ts';
import { CENTRE, CENTRED_ROOM, LEFT, TEXT_WIDTH, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';
import {
  DANGER,
  FAILED,
  accuracyText,
  besidePlace,
  creditLine,
  failedTexts,
  figure,
  figureName,
  finalTag,
  gradeLetter,
  gradePicture,
  judgementCells,
  judgementText,
  placeRoom,
  placeTexts,
  playerTexts,
  ppLine,
  rise,
  songText,
} from './results-parts.ts';

const EDGE = VISOR_INKS.edge;
const TONE = `(${FAILED} ? ${DANGER} : ${ACCENT})`;

const SIGHT = { y: 294, side: 520, inset: 14 } as const;
/** The dial round the grade: each tick is a share of the accuracy. */
const DIAL = { ticks: 60, every: 5, radius: 226, long: 30, short: 18, width: 5 } as const;
const HALF = { width: 341, height: 142 } as const;

function sight(context: PartContext): StyleNode[] {
  const { side, inset } = SIGHT;
  const picture = { width: side - 2 * inset, height: side - 2 * inset };
  const fill = context.motions.progress({ delay: 100, duration: 800 }, 'in-out-cubic');
  const lit = `index < round(clamp(play.accuracy, 0, 1) * ${DIAL.ticks} * ${fill})`;
  return [
    placed(
      'grade-sight',
      { x: CENTRE - side / 2, y: SIGHT.y, width: side, height: side },
      [
        placed('grade-inside', { x: inset, y: inset, ...picture }, gradePicture(picture), {
          extra: { clip: true },
        }),
        {
          type: 'repeat',
          id: 'dial',
          count: DIAL.ticks,
          max: DIAL.ticks,
          x: side / 2,
          y: side / 2,
          width: 0,
          height: 0,
          item: {
            type: 'group',
            id: 'dial-tick',
            width: 0,
            height: 0,
            rotate: `index * ${360 / DIAL.ticks}`,
            origin: [0, 0],
            children: [
              rect('dial-mark', {
                x: -DIAL.width / 2,
                y: -DIAL.radius,
                width: DIAL.width,
                height: `mod(index, ${DIAL.every}) == 0 ? ${DIAL.long} : ${DIAL.short}`,
                fill: `${lit} ? ${TONE} : alpha(theme.text, 0.2)`,
              }),
            ],
          },
        },
        ...edged(
          insetBrackets('grade-frame', {
            width: side,
            height: side,
            arm: 76,
            stroke: 6,
            colour: TONE,
          }),
          EDGE,
        ),
      ],
      { motion: { opacity: context.motions.progress({ delay: 100, duration: 400 }) } },
    ),
    ...edged(
      gradeLetter(context, {
        x: CENTRE,
        y: SIGHT.y + side / 2,
        size: 300,
        ssSize: 226,
      }),
      EDGE,
    ),
  ];
}

function song(context: PartContext): StyleNode {
  const line = { x: CENTRE, align: 'center', room: CENTRED_ROOM } as const;
  return placed(
    'song',
    { x: 0, y: 0 },
    [
      songText(context, 'title', {
        ...line,
        y: 952,
        size: 56,
        weight: 700,
        colour: 'theme.text',
        font: 'display',
      }),
      songText(context, 'version', { ...line, y: 1001, size: 38, weight: 600, colour: ACCENT }),
    ],
    { motion: rise(context, 550) },
  );
}

function module(id: string, x: number, colour: string): StyleNode {
  return insetBrackets(id, { x, ...HALF, arm: 28, stroke: 4, colour });
}

function mainFigures(context: PartContext): StyleNode {
  const right = WIDTH - HALF.width;
  return placed(
    'main-figures',
    { x: LEFT, y: 1022 },
    [
      module('pp-frame', 0, TONE),
      module('accuracy-frame', right, ACCENT),
      ppLine(context, {
        width: HALF.width,
        height: HALF.height,
        align: 'center',
        y: 103,
        size: 94,
        unitSize: 46,
        gap: 6,
        room: 309,
        numberRoom: 248,
        weight: 600,
        colour: ACCENT,
      }),
      ...failedTexts(context, {
        x: HALF.width / 2,
        align: 'center',
        y: 80,
        size: 68,
        weight: 700,
        timeY: 121,
        timeSize: 32,
        room: 305,
        colour: DANGER,
      }),
      accuracyText(context, {
        x: right + HALF.width / 2,
        y: 98,
        align: 'center',
        size: 78,
        weight: 600,
        colour: 'theme.text',
        room: 305,
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function rule(id: string, y: number): StyleNode[] {
  return [
    rect(`${id}-edge`, {
      y: y - 2,
      width: WIDTH,
      height: 7,
      fill: `alpha(${EDGE}, 0.75)`,
      outlineEdge: { auto: true },
    }),
    rect(id, { y, width: WIDTH, height: 3, fill: `alpha(${ACCENT}, 0.6)` }),
  ];
}

function comboAndScore(context: PartContext): StyleNode {
  const name = { y: 36, size: 28, colour: SECONDARY_TEXT } as const;
  const value = { y: 92, weight: 600, colour: 'theme.text' } as const;
  return placed(
    'combo-score',
    { x: LEFT, y: 1172, width: WIDTH, height: 112 },
    [
      figureName(context, 'combo', { ...name, x: 0 }),
      figure(context, 'combo', { ...value, x: 0, align: 'left', size: 54, room: 230 }),
      figureName(context, 'score', { ...name, x: 270 }),
      figure(context, 'score', { ...value, x: 270, align: 'left', size: 54, room: 408 }),
      ...rule('combo-score-rule', 108),
    ],
    { motion: rise(context, 750) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = { width: 168, height: 116 } as const;
  return judgementCells(
    { x: LEFT, y: 1296, width: WIDTH, height: cell.height, cell: cell.width, step: 176 },
    rise(context, 850),
    [
      insetBrackets('counts-frame', { ...cell, arm: 18, stroke: 3, colour: KIND_COLOUR }),
      judgementText(context, 'name', {
        x: 16,
        y: 42,
        size: 30,
        weight: 600,
        colour: KIND_COLOUR,
      }),
      judgementText(context, 'count', {
        x: 16,
        y: 97,
        size: 54,
        weight: 600,
        colour: 'theme.text',
        font: 'numbers',
        room: cell.width - 30,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const picture = 104;
  const nameX = 138;
  const place = placeRoom(286);
  return placed(
    'player-row',
    { x: LEFT, y: 1422 },
    [
      placed(
        'player-picture',
        { x: 8, y: 8, width: picture, height: picture },
        avatar(
          context,
          'result-avatar',
          picture,
          { kind: 'none' },
          { reach: 8, arm: 30, stroke: 4 },
        ),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 54,
        secondY: 102,
        size: 44,
        secondSize: 32,
        room: besidePlace(TEXT_WIDTH - nameX, place),
      }),
      ...placeTexts(context, {
        x: TEXT_WIDTH,
        align: 'right',
        y: 60,
        labelY: 103,
        size: 68,
        labelSize: 28,
        room: place,
      }),
    ],
    { motion: rise(context, 950) },
  );
}

export const BRACKET_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade in a dial lit as far as the accuracy, over the pp, the accuracy, the combo, the score, the judgements and the player in brackets.',
  nodes: (context) => [
    ...sight(context),
    ...[
      finalTag(context, {
        x: LEFT,
        y: 232,
        width: WIDTH,
        height: 50,
        size: 32,
        brackets: { arm: 12, stroke: 3, pad: 20, weight: 600 },
      }),
      placed(
        'grade-mods',
        { x: CENTRE - 300, y: 830, width: 600, height: 59 },
        modChips(context, {
          id: 'result-mods',
          size: 42,
          width: 600,
          align: 'center',
          brackets: { arm: 12, stroke: 3 },
        }),
        { visible: 'var(--showMods)', motion: rise(context, 450) },
      ),
      song(context),
      mainFigures(context),
      comboAndScore(context),
      judgements(context),
      player(context),
      creditLine(context, { x: LEFT, y: 1580, colour: SECONDARY_TEXT }),
    ].flatMap((node) => edged(node, EDGE)),
  ],
};
