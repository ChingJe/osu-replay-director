/** Arc's results of two plays: no boxes but the accent's under the leader, the figures between thin lines. */

import { SIDES, barLength, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT } from '../expr.ts';
import { avatar, cardText, placed, strut } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import type { VerticalCardDrawing } from '../vertical/drawing.ts';
import { creditLine, finalTag, rise } from '../vertical/results-parts.ts';
import { APART, COMPARED_ROWS, countedDifference } from './compared.ts';
import {
  entering,
  figureBlock,
  modsAndDate,
  pairName,
  ringedGrade,
  rowLabel,
  rowValue,
  songHead,
} from './parts.ts';
import { sided } from './sided.ts';

const WIDTH = 1920;
const TALL_WIDTH = 1080;

const COUNTING = { delay: 700, duration: 700 } as const;
const LINES = 'alpha(theme.text, 0.22)';
const ROW_LINES = 'alpha(theme.text, 0.12)';

/** The places of the parts of the left play; the right one's mirror them. */
const WIDE = {
  picture: { x: 80, y: 44, size: 120 },
  name: { inset: 148, y: 28, size: 52, room: 404 },
  mods: { y: 83, size: 24, dateSize: 27, room: 420 },
  grade: { x: 175, y: 230, size: 230 },
  figure: { x: 450, y: 265, width: 400, height: 160 },
  tracks: { x: 380, y: 505, width: 440, height: 10 },
  table: { x: 420, y: 580, width: 1080, height: 420, first: 32, step: 68 },
  value: { inset: 330, size: 40 },
} as const;

const mirrored = (side: Side, x: number, width = 0): number =>
  side === 'left' ? x : WIDTH - x - width;

/** How much of its track the play behind loses at a whole lead. */
const LOST = 0.6;

function wideSide(context: PartContext, side: Side): StyleNode[] {
  const { motions } = context;
  const { picture, name, mods, grade, figure } = WIDE;
  const left = side === 'left';
  const way = left ? -1 : 1;
  const end = left ? 'start' : 'end';
  const textAt = left ? name.inset : picture.size - name.inset;
  return sided(context, side, (own) => [
    entering(
      'player-row',
      { x: mirrored(side, picture.x, picture.size), y: picture.y },
      motions.from(way * 40, 0, { delay: 150, duration: 500 }),
      [
        ...avatar(own, 'avatar', picture.size, { kind: 'none' }),
        pairName(own, side, {
          x: textAt,
          y: name.y,
          align: end,
          size: name.size,
          room: name.room,
        }),
        modsAndDate(own, {
          id: 'played',
          x: left ? textAt : textAt - mods.room,
          y: mods.y,
          width: mods.room,
          size: mods.size,
          dateSize: mods.dateSize,
          align: end,
        }),
      ],
    ),
    entering(
      'grade',
      {
        x: mirrored(side, grade.x, grade.size),
        y: grade.y,
        width: grade.size,
        height: grade.size,
      },
      { opacity: motions.progress({ delay: 250, duration: 400 }) },
      ringedGrade(own, side, grade.size),
    ),
    entering(
      'figure-block',
      {
        x: mirrored(side, figure.x, figure.width),
        y: figure.y,
        width: figure.width,
        height: figure.height,
      },
      motions.from(way * 46, 0, { delay: 400, duration: 500 }),
      figureBlock(own, side, {
        width: figure.width,
        height: figure.height,
        size: '112',
        smallSize: 31,
        counting: COUNTING,
      }),
    ),
  ]);
}

/** The tracks of the comparison in the play, the difference between them. */
function tracks(context: PartContext): StyleNode {
  const { motions } = context;
  const { x, y, width, height } = WIDE.tracks;
  const grown = motions.progress({ delay: 800, duration: 700 });
  const difference = countedDifference(context.tests, motions.progress(COUNTING), ' pp');
  return entering(
    'middle-tracks',
    { x: 0, y, width: WIDTH, height },
    { visible: APART, opacity: motions.progress({ delay: 700, duration: 300 }) },
    [
      ...SIDES.flatMap((side): StyleNode[] => {
        const at = mirrored(side, x, width);
        const length = `${barLength(side, width, LOST)} * ${grown}`;
        return [
          {
            type: 'rect',
            id: `${side}-bed`,
            x: at,
            width,
            height,
            fill: 'alpha(theme.text, 0.18)',
          },
          {
            type: 'rect',
            id: `${side}-track`,
            x: side === 'left' ? `${at + width} - ${length}` : at,
            width: length,
            height,
            fill: `${leads(side)} ? ${ACCENT} : ${SECONDARY_TEXT}`,
          },
        ];
      }),
      cardText(context, {
        id: 'difference',
        text: difference.text,
        x: WIDTH / 2,
        y: height / 2,
        align: 'center',
        valign: 'middle',
        size: 54,
        weight: 900,
        colour: `var(--leader) == 'none' ? theme.text : ${ACCENT}`,
        font: 'numbers',
        evenFit: WIDTH - 2 * (x + width) - 24,
        extra: { textEdge: 'cap', opacity: difference.opacity },
      }),
    ],
  );
}

function table(context: PartContext): StyleNode {
  const { motions } = context;
  const { x, y, width, height, first, step } = WIDE.table;
  const { inset, size } = WIDE.value;
  const rule = (id: string, at: number, extra: Record<string, unknown>): StyleNode => ({
    type: 'rect',
    id,
    y: at - 1,
    width,
    height: 2,
    fill: LINES,
    ...extra,
  });
  return entering(
    'middle-table',
    { x, y, width, height },
    motions.from(0, 26, { delay: 600, duration: 450 }),
    [
      rule('table-top', 0, {}),
      rule('table-bottom', height, {}),
      ...COMPARED_ROWS.flatMap((row, at): StyleNode[] => {
        const middle = first + at * step;
        const value = (side: Side): StyleNode => ({
          type: 'group',
          id: `${side}-${row.id}-cell`,
          x: side === 'left' ? 0 : width - inset,
          width: inset,
          layout: { direction: 'row', gap: 0, align: side === 'left' ? 'end' : 'start' },
          children: [
            rowValue(context, row, side, {
              y: middle,
              size,
              align: side === 'left' ? 'end' : 'start',
              counting: COUNTING,
              line: {
                y: 24,
                height: 5,
                enter: { delay: 1400, duration: 300 },
              },
            }),
          ],
        });
        return [
          ...SIDES.map(value),
          rowLabel(context, row, { x: width / 2, y: middle, size: 30, room: 400 }),
          ...(at === COMPARED_ROWS.length - 1
            ? []
            : [
                rule(`${row.id}-rule`, middle + 42, {
                  x: 50,
                  width: width - 100,
                  fill: ROW_LINES,
                }),
              ]),
        ];
      }),
    ],
  );
}

export const PLAIN_PAIR_RESULTS: VerticalCardDrawing = {
  describes:
    'The results of two plays side by side: each with its grade and its figure, the difference between them, and a table that marks the better of every value.',
  nodes: (context) => [
    entering(
      'head',
      { x: 0, y: 34, width: WIDTH },
      context.motions.from(0, -24, { delay: 0, duration: 520 }),
      [
        songHead(context, {
          width: WIDTH,
          size: 48,
          room: 520,
          lineRoom: 620,
          chip: 43,
          weight: 700,
        }),
      ],
    ),
    placed(
      'middle-final',
      { x: 0, y: 'var(--mapperBelow) ? 222 : 196', width: WIDTH, height: 40 },
      [finalTag(context, { x: 0, y: 0, width: WIDTH, height: 40, size: 24 })],
    ),
    ...SIDES.flatMap((side) => wideSide(context, side)),
    tracks(context),
    table(context),
    creditLine(context, { x: 80, y: 1050, colour: SECONDARY_TEXT }),
  ],
};

const TALL = {
  /** What a phone leaves free of its own buttons, top to bottom. */
  top: 236,
  least: 28,
  height: 1280,
  column: 680,
  head: { picture: 130, under: 90, gap: 20, name: 60, nameY: 32, modsY: 78 },
  mods: { size: 31, dateSize: 35, height: 43 },
  block: { x: 190, grade: 164, gap: 24, width: 502 },
  table: { x: 190, width: 700, height: 252, value: 60, label: 34, first: 56, step: 70, gap: 46 },
} as const;

/** The space between the parts, px: what the tag of a card before the end and two rows of mods leave. */
const TALL_SPACE =
  '(scene.finalTag ? (var(--many) ? 20 : 27) : var(--many) ? 32 : 41) - (var(--mapperBelow) ? 7 : 0)';

const ROWS_GAP = 10;

/** More mods than this leave the day of the play no room beside them under the name. */
const MODS_BESIDE_DATE = 3;

/** The player over or under the figures of the play, in the middle: two lines beside the picture, or three rows. */
function tallHead(context: PartContext, side: Side, delay: number): StyleNode[] {
  const { picture, under, gap, name, nameY, modsY } = TALL.head;
  const { size, dateSize } = TALL.mods;
  const many = context.tests.named(
    'many',
    `var(--showMods) and max(length(left.play.modBadges), length(right.play.modBadges)) > ${MODS_BESIDE_DATE}`,
  );
  const rows = under + ROWS_GAP + TALL.mods.height;
  const person = (
    id: string,
    own: PartContext,
    pictureSize: number,
    beside: readonly StyleNode[],
  ): StyleNode => ({
    type: 'group',
    id,
    width: TALL_WIDTH,
    height: pictureSize,
    layout: { direction: 'row', gap: 0, align: 'center' },
    children: [
      {
        type: 'group',
        id: `${id}-inside`,
        hug: true,
        layout: { direction: 'row', gap },
        children: [
          placed(
            `${id}-picture-at`,
            { x: 0, y: 0, width: pictureSize, height: pictureSize },
            avatar(own, `${id}-avatar`, pictureSize, { kind: 'none' }),
          ),
          {
            type: 'group',
            id: `${id}-beside`,
            hug: true,
            children: [strut(`${id}-strut`, 1, pictureSize), ...beside],
          },
        ],
      },
    ],
  });
  const text = (room: number, y: number, id: string) => ({ room, y, id });
  const nameIn = (own: PartContext, { room, y, id }: ReturnType<typeof text>): StyleNode =>
    pairName(own, side, { id, y, size: name, room });
  return sided(context, side, (own) => [
    entering(
      'player-row',
      { x: 0, y: 0, width: TALL_WIDTH, height: `${many} ? ${rows} : ${picture}` },
      rise(context, delay),
      [
        {
          ...person('head', own, picture, [
            nameIn(own, text(TALL.column - picture - gap, nameY + 3, 'name')),
            modsAndDate(own, {
              id: 'played',
              y: modsY + 3,
              width: TALL.column - picture - gap,
              size,
              dateSize,
              align: 'start',
            }),
          ]),
          visible: `not (${many})`,
        },
        {
          type: 'group',
          id: 'rows',
          visible: many,
          width: TALL_WIDTH,
          height: rows,
          layout: { direction: 'column', gap: ROWS_GAP },
          children: [
            person('row', own, under, [
              nameIn(own, text(TALL.column - under - gap, under / 2, 'row-name')),
            ]),
            modsAndDate(own, {
              id: 'row-played',
              x: (TALL_WIDTH - TALL.column) / 2,
              y: 0,
              width: TALL.column,
              size,
              dateSize,
              align: 'center',
            }),
          ],
        },
      ],
    ),
  ]);
}

function tallFigure(context: PartContext, side: Side, delay: number): StyleNode[] {
  const { x, grade, gap, width } = TALL.block;
  const widest = 'max(round(left.pp) ?? 0, round(right.pp) ?? 0)';
  return sided(context, side, (own) => [
    placed(
      'result',
      { x, y: 0, width: grade + gap + width, height: grade },
      [
        placed('grade', { x: 0, y: 0, width: grade, height: grade }, ringedGrade(own, side, grade)),
        placed(
          'figure-block',
          { x: grade + gap, y: 0, width, height: grade },
          figureBlock(own, side, {
            width,
            height: grade,
            size: `(${widest} > 999 ? 100 : 132)`,
            smallSize: 40,
            counting: COUNTING,
            withDifference: true,
          }),
        ),
      ],
      { motion: rise(context, delay) },
    ),
  ]);
}

function tallTable(context: PartContext, delay: number): StyleNode {
  const { x, width, height, value, label, first, step, gap } = TALL.table;
  const rule = (id: string, y: number): StyleNode => ({
    type: 'rect',
    id,
    y,
    width,
    height: 2,
    fill: LINES,
  });
  return entering('middle-table', { x, y: 0, width, height }, rise(context, delay), [
    rule('table-top', 0),
    rule('table-bottom', height - 2),
    {
      type: 'group',
      id: 'table-columns',
      width,
      height,
      layout: { direction: 'row', gap: 0, align: 'center' },
      children: [
        {
          type: 'group',
          id: 'table-fit',
          hug: true,
          height,
          fitWidth: width - 20,
          origin: ['50%', '50%'],
          layout: { direction: 'row', gap },
          children: COMPARED_ROWS.slice(0, 3).map((row): StyleNode => {
            const valueAt = (side: Side, y: number): StyleNode =>
              rowValue(context, row, side, {
                y,
                size: value,
                align: 'center',
                counting: COUNTING,
              });
            return {
              type: 'group',
              id: `${row.id}-column`,
              hug: true,
              children: [
                valueAt('left', first),
                rowLabel(context, row, { y: first + step, size: label, room: 320 }),
                valueAt('right', first + 2 * step),
              ],
            };
          }),
        },
      ],
    },
  ]);
}

export const PLAIN_PAIR_VERTICAL_RESULTS: VerticalCardDrawing = {
  describes:
    'The results of two plays over each other: each with its grade and its figure, and between them the accuracy, the combo and the misses of both.',
  nodes: (context) => {
    const { tests } = context;
    const space = tests.named('space', TALL_SPACE);
    const between = (id: string, share = 1): StyleNode =>
      strut(`${id}-strut`, 1, share === 1 ? space : `${space} * ${share}`);
    const tag = finalTag(context, { x: 0, y: 0, width: TALL_WIDTH, height: 40, size: 28 });
    return [
      {
        type: 'group',
        id: 'stack',
        x: 0,
        y: TALL.top,
        width: TALL_WIDTH,
        height: TALL.height,
        layout: { direction: 'column', gap: 0, align: 'center' },
        children: [
          tag,
          { ...between('final'), visible: 'scene.finalTag' },
          placed(
            'song-at',
            { x: 0, y: 0, width: TALL_WIDTH },
            [
              songHead(context, {
                width: TALL_WIDTH,
                size: 57,
                room: 620,
                lineRoom: 680,
                least: TALL.least,
                chip: 52,
                weight: 700,
              }),
            ],
            { motion: rise(context, 100), extra: { hug: true } },
          ),
          between('song', 1.4),
          ...tallHead(context, 'left', 200),
          between('first'),
          ...tallFigure(context, 'left', 300),
          between('second'),
          tallTable(context, 450),
          between('third'),
          ...tallFigure(context, 'right', 600),
          between('fourth'),
          ...tallHead(context, 'right', 700),
          { ...between('last', 0.8), visible: 'var(--credit)' },
          placed(
            'credit-at',
            { x: 0, y: 0, width: TALL_WIDTH, height: 28 },
            [
              creditLine(context, {
                x: TALL_WIDTH / 2,
                y: 24,
                align: 'center',
                colour: SECONDARY_TEXT,
              }),
            ],
            { visible: 'var(--credit)' },
          ),
        ],
      },
    ];
  },
};
