/** The results of two plays, side by side or one over the other, with the parts a look gives them. */

import { SIDES } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { StyleNode } from '../../../types.ts';
import { placed, strut } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import type { VerticalCardDrawing } from '../vertical/drawing.ts';
import { creditLine, finalTag, rise } from '../vertical/results-parts.ts';
import { COMPARED_ROWS } from './compared.ts';
import { entering, modsAndDate, pairName, rowLabel, rowValue, songHead } from './parts.ts';
import { portrait } from './portrait.ts';
import { sided } from './sided.ts';
import type { PairResultsLook } from './style.ts';

const WIDTH = 1920;
const TALL_WIDTH = 1080;

const COUNTING = { delay: 700, duration: 700 } as const;

/** What a plate reaches beyond the title it stands behind, over and under it. */
const TITLE_PAD = 7;

/** The places of the parts of the left play; the right one's mirror them. */
const WIDE = {
  picture: { x: 80, y: 44, size: 120 },
  name: { inset: 148, y: 28, size: 52, room: 404 },
  mods: { y: 83, size: 24, dateSize: 27, room: 420 },
  grade: { x: 175, size: 230 },
  figure: { x: 450, width: 400, height: 160 },
  table: { x: 420, y: 580, width: 1080, height: 420, first: 32, step: 68 },
  value: { inset: 330, size: 40 },
} as const;

/** Where a box `width` wide at `x` on the left stands on `side`. */
export const mirrored = (side: Side, x: number, width = 0): number =>
  side === 'left' ? x : WIDTH - x - width;

function wideSide(context: PartContext, look: PairResultsLook, side: Side): StyleNode[] {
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
        ...portrait(own, look, 'avatar', picture.size, side),
        pairName(own, side, {
          x: textAt,
          y: name.y,
          align: end,
          size: name.size,
          room: name.room,
          weight: look.nameWeight,
          plate: look.namePlate,
        }),
        modsAndDate(own, {
          id: 'played',
          x: left ? textAt : textAt - mods.room,
          y: mods.y,
          width: mods.room,
          size: mods.size,
          dateSize: mods.dateSize,
          align: end,
          colour: look.quiet,
        }),
      ],
    ),
    entering(
      'grade',
      {
        x: mirrored(side, grade.x, grade.size),
        y: look.wide.gradeY - grade.size / 2,
        width: grade.size,
        height: grade.size,
      },
      { opacity: motions.progress({ delay: 250, duration: 400 }) },
      look.grade(own, side, grade.size),
    ),
    entering(
      'figure-block',
      {
        x: mirrored(side, (look.wide.figureAt ?? figure).x, (look.wide.figureAt ?? figure).width),
        y: look.wide.figureY,
        width: (look.wide.figureAt ?? figure).width,
        height: figure.height,
      },
      motions.from(way * 46, 0, { delay: 400, duration: 500 }),
      look.figure(own, side, {
        width: (look.wide.figureAt ?? figure).width,
        height: figure.height,
        size: '112',
        smallSize: 31,
        counting: COUNTING,
        ...(look.wide.differenceInFigure === true
          ? { withDifference: true as const, tieApart: true as const }
          : {}),
      }),
    ),
  ]);
}

/** The rule under a row of the table, whole or in dashes. */
function ruleLine(
  row: string,
  y: number,
  width: number,
  { height, fill, dash }: PairResultsLook['wide']['rowRule'],
): StyleNode {
  const line = { type: 'rect', id: `${row}-rule`, height, fill } as const;
  if (dash === undefined) return { ...line, x: 50, y, width };
  const count = Math.floor((width + dash) / (2 * dash));
  return {
    type: 'repeat',
    id: `${row}-rules`,
    count: String(count),
    max: count,
    x: 50,
    y,
    width: 0,
    height: 0,
    item: { ...line, x: `index * ${2 * dash}`, width: dash },
  };
}

function table(context: PartContext, look: PairResultsLook): StyleNode {
  const { motions } = context;
  const { x, y, width, height, first, step } = WIDE.table;
  const { inset, size } = WIDE.value;
  const { table: frame, rowRule } = look.wide;
  return entering(
    'middle-table',
    { x, y, width, height },
    motions.from(0, 26, { delay: 600, duration: 450 }),
    [
      ...frame(width, height),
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
              look: look.value,
              marked: { delay: 1400, duration: 300 },
            }),
          ],
        });
        return [
          ...SIDES.map(value),
          rowLabel(context, row, {
            x: width / 2,
            y: middle,
            size: 30,
            room: 400,
            weight: look.labelWeight,
            chip: look.labelChip,
          }),
          ...(at === COMPARED_ROWS.length - 1
            ? []
            : [ruleLine(row.id, middle + 42 - rowRule.height / 2, width - 100, rowRule)]),
        ];
      }),
    ],
  );
}

/** The song at the head of the wide card, on the look's plate where it has one. */
function wideTitle(context: PartContext, look: PairResultsLook): StyleNode {
  const { titlePlate } = look.wide;
  const song = songHead(context, {
    width: WIDTH,
    size: 48,
    room: 520,
    lineRoom: look.wide.songLine ?? 620,
    chip: 43,
    weight: 700,
    colour: look.songColour ?? look.quiet,
    balanced: look.balancedTitle === true,
    whole: look.wholeTitle === true,
    starPlate: look.starPlate,
  });
  const enter = context.motions.from(0, -24, { delay: 0, duration: 520 });
  if (titlePlate === undefined) {
    return entering('head', { x: 0, y: 34, width: WIDTH }, enter, [song]);
  }
  return placed(
    'head',
    { x: 0, y: 34 - TITLE_PAD, width: WIDTH },
    [...titlePlate(), strut('song-span', WIDTH, 0), song],
    { motion: enter, extra: { hug: true, padding: [TITLE_PAD, 0, TITLE_PAD, 0] } },
  );
}

const wide = (context: PartContext, look: PairResultsLook): StyleNode[] => [
  wideTitle(context, look),
  placed('middle-final', { x: 0, y: 'var(--mapperBelow) ? 222 : 196', width: WIDTH, height: 40 }, [
    finalTag(context, { x: 0, y: 0, width: WIDTH, height: 40, size: 24 }),
  ]),
  ...SIDES.flatMap((side) => wideSide(context, look, side)),
  ...look.wide.difference(context, COUNTING),
  table(context, look),
  creditLine(context, {
    x: 80,
    y: 1050,
    colour: look.quiet,
    ...(look.wide.creditCaption === true ? { caption: true } : {}),
  }),
];

const TALL = {
  /** What a phone leaves free of its own buttons, top to bottom. */
  top: 236,
  least: 28,
  height: 1280,
  head: { picture: 130, under: 90, gap: 20, name: 60, nameY: 32, modsY: 78 },
  mods: { size: 31, dateSize: 35, height: 43 },
  grade: 164,
  table: { height: 252, value: 60, label: 34, first: 56, step: 70, gap: 46 },
  /** What the plate of a player's rows reaches beyond them, over and under. */
  rowsPad: 10,
} as const;

/** The space between the parts, px: what the tag of a card before the end and two rows of mods leave. */
const TALL_SPACE =
  '(scene.finalTag ? (var(--many) ? 20 : 27) : var(--many) ? 32 : 41) - (var(--mapperBelow) ? 7 : 0)';

const ROWS_GAP = 10;

/** More mods than this leave the day of the play no room beside them under the name. */
const MODS_BESIDE_DATE = 3;

/** The player over or under the figures of the play, in the middle: two lines beside the picture, or three rows. */
function tallHead(
  context: PartContext,
  look: PairResultsLook,
  side: Side,
  delay: number,
): StyleNode[] {
  const { picture, under, gap, name, nameY, modsY } = TALL.head;
  const { size, dateSize } = TALL.mods;
  const { head, plates } = look.tall;
  /** What a frame drawn outside its picture adds under the square the picture is given. */
  const foot = look.frame === undefined ? 0 : look.frame.foot - look.frame.over;
  const many = context.tests.named(
    'many',
    `var(--showMods) and max(length(left.play.modBadges), length(right.play.modBadges)) > ${MODS_BESIDE_DATE}`,
  );
  const rows = under + foot + ROWS_GAP + TALL.mods.height;
  // A look that stacks its plates a step apart has one behind these rows.
  const pad = look.tall.step === undefined ? 0 : TALL.rowsPad;
  const box = `${many} ? ${rows + 2 * pad} : ${head.height}`;
  const person = (
    id: string,
    own: PartContext,
    pictureSize: number,
    beside: readonly StyleNode[],
  ): StyleNode => ({
    type: 'group',
    id,
    width: TALL_WIDTH,
    height: pictureSize + foot,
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
            portrait(own, look, `${id}-avatar`, pictureSize, side),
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
    pairName(own, side, {
      id,
      y,
      size: name,
      room,
      weight: look.nameWeight,
      plate: look.namePlate,
    });
  return sided(context, side, (own) => [
    entering('player-row', { x: 0, y: 0, width: TALL_WIDTH, height: box }, rise(context, delay), [
      ...(plates?.head(head.width, box) ?? []),
      {
        ...person('head', own, picture, [
          nameIn(own, text(head.width - picture - gap, look.tall.rows?.name ?? nameY + 3, 'name')),
          modsAndDate(own, {
            id: 'played',
            y: look.tall.rows?.mods ?? modsY + 3,
            width: head.width - picture - gap,
            size,
            dateSize,
            align: 'start',
            colour: look.quiet,
          }),
        ]),
        y: (head.height - picture - foot) / 2,
        visible: `not (${many})`,
      },
      {
        type: 'group',
        id: 'rows',
        visible: many,
        y: pad,
        width: TALL_WIDTH,
        height: rows,
        layout: { direction: 'column', gap: ROWS_GAP },
        children: [
          person('row', own, under, [
            nameIn(own, text(head.width - under - gap, under / 2, 'row-name')),
          ]),
          modsAndDate(own, {
            id: 'row-played',
            x: (TALL_WIDTH - head.width) / 2,
            y: 0,
            width: head.width,
            size,
            dateSize,
            align: 'center',
            colour: look.quiet,
          }),
        ],
      },
    ]),
  ]);
}

function tallFigure(
  context: PartContext,
  look: PairResultsLook,
  side: Side,
  delay: number,
): StyleNode[] {
  const { grade, figure } = look.tall;
  const widest = 'max(round(left.pp) ?? 0, round(right.pp) ?? 0)';
  return sided(context, side, (own) => [
    placed(
      'result',
      { x: grade.x, y: 0, width: figure.x + figure.width - grade.x, height: TALL.grade },
      [
        placed(
          'grade',
          { x: 0, y: (TALL.grade - grade.size) / 2, width: grade.size, height: grade.size },
          look.grade(own, side, grade.size, true),
        ),
        placed(
          'figure-block',
          { x: figure.x - grade.x, y: 0, width: figure.width, height: TALL.grade },
          look.figure(own, side, {
            width: figure.width,
            height: TALL.grade,
            size: `(${widest} > 999 ? 100 : 132)`,
            smallSize: 40,
            counting: COUNTING,
            withDifference: true,
            tall: true,
          }),
        ),
      ],
      { motion: rise(context, delay) },
    ),
  ]);
}

function tallTable(context: PartContext, look: PairResultsLook, delay: number): StyleNode {
  const { height, value, label, first, step, gap } = TALL.table;
  const { x, width } = look.tall.table;
  return entering('middle-table', { x, y: 0, width, height }, rise(context, delay), [
    ...look.tall.frame(width, height),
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
          fitWidth: width - 2 * (look.tall.table.inner ?? 10),
          origin: ['50%', '50%'],
          layout: { direction: 'row', gap },
          children: COMPARED_ROWS.slice(0, 3).map((row): StyleNode => {
            const valueAt = (side: Side, y: number): StyleNode =>
              rowValue(context, row, side, {
                y,
                size: value,
                align: 'center',
                counting: COUNTING,
                look: look.value,
              });
            return {
              type: 'group',
              id: `${row.id}-column`,
              hug: true,
              children: [
                valueAt('left', first),
                rowLabel(context, row, {
                  y: first + step,
                  size: label,
                  room: 320,
                  weight: look.labelWeight,
                  chip: look.labelChip,
                  ...(look.tall.labelSpacing === undefined
                    ? {}
                    : { spacing: look.tall.labelSpacing }),
                }),
                valueAt('right', first + 2 * step),
              ],
            };
          }),
        },
      ],
    },
  ]);
}

/** The song at the head of the column, on the look's plate. */
function tallTitle(context: PartContext, look: PairResultsLook): StyleNode {
  const { plates, mapperBelow } = look.tall;
  const song = songHead(context, {
    width: TALL_WIDTH,
    size: 57,
    room: look.tall.title.room,
    lineRoom: look.tall.title.line,
    padded: look.tall.title.padded === true,
    least: TALL.least,
    chip: 52,
    weight: 700,
    colour: look.songColour ?? look.quiet,
    ...(mapperBelow === true ? { mapperBelow } : {}),
    balanced: look.balancedTitle === true,
    whole: look.wholeTitle === true,
    starPlate: look.starPlate,
  });
  if (plates === undefined) {
    return placed('song-at', { x: 0, y: 0, width: TALL_WIDTH }, [song], {
      motion: rise(context, 100),
      extra: { hug: true },
    });
  }
  return placed(
    'song-at',
    { x: 0, y: 0, width: TALL_WIDTH },
    [...plates.title(look.tall.head.width), strut('song-span', TALL_WIDTH, 0), song],
    {
      motion: rise(context, 100),
      extra: { hug: true, padding: [TITLE_PAD, 0, TITLE_PAD, 0] },
    },
  );
}

/** The column of the parts of a card of two plays over each other. */
function tall(context: PartContext, look: PairResultsLook): StyleNode[] {
  const { tests } = context;
  const { step, plates } = look.tall;
  const space =
    step === undefined ? tests.named('space', look.tall.space ?? TALL_SPACE) : String(step);
  const between = (id: string, share = 1): StyleNode =>
    strut(`${id}-strut`, 1, step ?? (share === 1 ? space : `${space} * ${share}`));
  const tag = finalTag(context, { x: 0, y: 0, width: TALL_WIDTH, height: 40, size: 28 });
  const credit = plates?.credit;
  const creditHeight = credit === undefined ? 28 : 40;
  return [
    {
      type: 'group',
      id: 'stack',
      x: 0,
      y: TALL.top + (look.tall.drop ?? 0),
      width: TALL_WIDTH,
      height: TALL.height - (look.tall.drop ?? 0),
      layout: { direction: 'column', gap: 0, align: 'center' },
      children: [
        tag,
        { ...between('final'), visible: 'scene.finalTag' },
        tallTitle(context, look),
        between('song', 1.4),
        ...tallHead(context, look, 'left', 200),
        between('first'),
        ...tallFigure(context, look, 'left', 300),
        between('second'),
        tallTable(context, look, 450),
        between('third'),
        ...tallFigure(context, look, 'right', 600),
        between('fourth'),
        ...tallHead(context, look, 'right', 700),
        { ...between('last', 0.8), visible: 'var(--credit)' },
        placed(
          'credit-at',
          { x: 0, y: 0, width: TALL_WIDTH, height: creditHeight },
          [
            ...(credit?.(look.tall.head.width) ?? []),
            creditLine(context, {
              x: TALL_WIDTH / 2,
              y: creditHeight === 28 ? 24 : 30,
              align: 'center',
              colour: look.quiet,
            }),
          ],
          { visible: 'var(--credit)' },
        ),
      ],
    },
  ];
}

/** The two shapes of the results card of two plays in `look`. */
export function pairResults(look: PairResultsLook): {
  readonly horizontal: VerticalCardDrawing;
  readonly vertical: VerticalCardDrawing;
} {
  return {
    horizontal: {
      describes:
        'The results of two plays side by side: each with its grade and its figure, the difference between them, and a table that marks the better of every value.',
      nodes: (context) => wide(context, look),
    },
    vertical: {
      describes:
        'The results of two plays over each other: each with its grade and its figure, and between them the accuracy, the combo and the misses of both.',
      nodes: (context) => tall(context, look),
    },
  };
}
