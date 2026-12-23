/**
 * The mods of a leaderboard row on lines under each other: a row with more than three mods has two
 * on each line, and a row whose speed mod runs at a rate of its own has the rate on the line under
 * its mods. The column keeps its place and its width; what more mods there are than its lines hold
 * two by two is on the last line, drawn smaller (a column of two lines shares them evenly). The
 * mods are words, or the icons of the clip's skin laid out in the same way, none over another.
 * Every other row keeps its one line (`ONE_LINE_OF_MODS`).
 */

import type { StyleNode } from '../../types.ts';
import { MODS_TEXT_FLOOR } from '../leaderboard-shared.ts';
import { MOD_ICON_HEIGHT, modIconsGroup } from './mod-icons.ts';
import type { ModBadgeLook } from './mod-icons.ts';

/** The most mods a row writes on one line. */
export const MODS_ON_ONE_LINE = 3;

/** How many mods a row has: only the last of `item.mods` can have three letters. */
const COUNT = 'floor(length(item.mods) / 2)';

const ON_LINES = `(${COUNT} > ${MODS_ON_ONE_LINE} or item.speed != null)`;

/** Whether a row has its mods, if any, on one line. */
export const ONE_LINE_OF_MODS = `not ${ON_LINES}`;

/** The size of the words, px at the row's full size: 12 px in a video 1080 px high. */
const LEAST_SIZE = 11.33;

/** How far apart the middles of the lines are when there are two, three and four of them. */
const PITCHES = [12, 11.4, 9.7] as const;

/** The space between two lines of icons, px. */
const ICON_LINE_GAP = 1.2;

/** The rate of a row's speed mod. */
const SPEED = '{fixed(item.speed, 2)}×';

/** The most icons drawn on the last line: as many as the shapes a frame may have allow. */
const MOST_ON_LAST_LINE = 8;

export interface RowModsLook {
  /** The left edge of the column (an expression) and its width; `inner` is the room of the words in it. */
  readonly x: string;
  readonly width: number;
  readonly inner: number;
  readonly align: 'center' | 'right';
  /** The most lines the column has room for. */
  readonly lines: 2 | 4;
  /** The middle of the lines in the row, and that of four lines and of the icons where it is another. */
  readonly middle: number;
  readonly middleOfFour?: number;
  readonly middleOfIcons?: number;
  /** How far apart the lines are, when not as `PITCHES` says: by how many there are, from two. */
  readonly pitches?: readonly number[];
  /** The size of the words on the one line of the other rows: they are not smaller here, but on four lines. */
  readonly size: number;
  readonly text: (spec: {
    readonly id: string;
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly size: string | number;
  }) => StyleNode;
  /** The plate behind the words, from `y` and `height` high. */
  readonly plate?: (spec: {
    readonly y: string | number;
    readonly height: string | number;
  }) => StyleNode;
  /** The most a plate is high. */
  readonly plateHeight?: number;
  /** The height the lines of icons share. */
  readonly iconsHeight: number;
  readonly badge: ModBadgeLook;
  /** The colour of the speed under the icons, where no plate is behind it. */
  readonly speedInk: string;
}

/** What a plate has besides the space from its first line to its last: the capitals and their margins, px. */
const PLATE_ROOM = 12;

/** The height of a line of words: they stand on its middle. */
const LINE = 12;

/** The words of one line, squeezed in width to the room and, when that is not enough, drawn smaller. */
function wordLine(
  look: RowModsLook,
  spec: {
    readonly id: string;
    readonly visible?: string;
    readonly text: string;
    readonly x: number;
    readonly y: string | number;
    readonly size: string | number;
    readonly colour?: string;
    readonly align: 'start' | 'center' | 'end';
    readonly room?: number;
  },
): StyleNode {
  const { id, x, y, align, room = look.inner } = spec;
  return {
    type: 'group',
    id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    x,
    y,
    width: room,
    height: LINE,
    layout: { direction: 'row', gap: 0, align },
    children: [
      {
        type: 'group',
        id: `${id}-fit`,
        hug: true,
        height: LINE,
        origin: [{ start: 0, center: '50%', end: '100%' }[align], '50%'],
        fitWidth: room,
        children: [
          {
            ...look.text({ id: `${id}-text`, text: spec.text, x: 0, y: LINE / 2, size: spec.size }),
            ...(spec.colour === undefined ? {} : { colour: spec.colour }),
            align: 'left',
            valign: 'middle',
            textEdge: 'cap',
            maxWidth: room,
            shrink: 'x',
            minShrink: MODS_TEXT_FLOOR,
          },
        ],
      },
    ],
  };
}

/** The mods of the rows that have them on lines (every row but those of `ONE_LINE_OF_MODS`). */
export function modLines(look: RowModsLook): StyleNode[] {
  const rate = 'item.speed != null';
  const most = `(${rate} ? ${look.lines - 1} : ${look.lines})`;
  // How many lines the mods take, how many are on each, and how many lines there are with the rate.
  const lines = `(${COUNT} <= ${MODS_ON_ONE_LINE} ? 1 : min(${most}, ceil(${COUNT} / 2)))`;
  const each = look.lines === 2 ? `ceil(${COUNT} / ${lines})` : '2';
  const all = `${lines} + (${rate} ? 1 : 0)`;
  // The lines before the last one of mods, which has all that are left.
  const before = Array.from({ length: look.lines - 1 }, (_, line) => line);
  // What is `of(count)` for each number of lines a row can have, from two.
  const byLines = (of: (count: number) => number): string | number => {
    const values = before.map((line) => Number(of(line + 2).toFixed(3)));
    return values.every((value) => value === values[0])
      ? values[0]!
      : `pick(${all} - 2, ${values.join(', ')})`;
  };

  const pitchOf = (count: number): number => (look.pitches ?? PITCHES)[count - 2]!;
  const middleOf = (count: number): number =>
    count === 4 ? (look.middleOfFour ?? look.middle) : look.middle;
  const wordY = (lineOf: (count: number) => number) =>
    byLines(
      (count) => middleOf(count) + (lineOf(count) - (count - 1) / 2) * pitchOf(count) - LINE / 2,
    );
  const size = byLines((count) => (count === 4 ? LEAST_SIZE : Math.max(look.size, LEAST_SIZE)));
  const plateOf = (count: number): number =>
    look.lines === 2
      ? look.plateHeight!
      : Math.min(look.plateHeight!, (count - 1) * pitchOf(count) + PLATE_ROOM);
  const pad = look.align === 'right' ? look.width - look.inner : (look.width - look.inner) / 2;
  const align = look.align === 'right' ? 'end' : 'center';

  // The icons are drawn at their own height in a group that is drawn smaller to the lines' height.
  const iconHeightOf = (count: number): number =>
    Math.min(MOD_ICON_HEIGHT, (look.iconsHeight - (count - 1) * ICON_LINE_GAP) / count);
  const iconY = (lineOf: (count: number) => number, above = 0) =>
    byLines((count) => {
      const pitch = iconHeightOf(count) + ICON_LINE_GAP;
      const middle = look.middleOfIcons ?? look.middle;
      return middle + (lineOf(count) - (count - 1) / 2) * pitch - above;
    });
  const foot = (count: number): number => count - 1;
  // The last line of mods is the lowest, or the one above the rate.
  const lastY = (yOf: (lineOf: (count: number) => number) => string | number): string =>
    `${rate} ? ${yOf((count) => count - 2)} : ${yOf(foot)}`;
  const iconLine = (
    line: number | 'last',
    spec: { visible: string; y: string | number; from: string; to: string; max: number },
  ): StyleNode => ({
    type: 'group',
    id: `mod-icons-line-${line}`,
    visible: spec.visible,
    y: spec.y,
    scale: byLines((count) => iconHeightOf(count) / MOD_ICON_HEIGHT),
    origin: [0, 0],
    children: [
      modIconsGroup({
        x: 0,
        y: -MOD_ICON_HEIGHT / 2,
        column: byLines((count) => (look.width * MOD_ICON_HEIGHT) / iconHeightOf(count)),
        height: MOD_ICON_HEIGHT,
        visible: 'true',
        each: `slice(leaderboard.rowMods, ${spec.from}, ${spec.to})`,
        max: spec.max,
        overlaps: false,
        suffix: `-${line}`,
        badge: look.badge,
      }),
    ],
  });
  return [
    {
      type: 'group',
      id: 'mod-lines',
      visible: `${ON_LINES} and item.hasModIcons != true`,
      x: look.x,
      width: look.width,
      children: [
        ...(look.plate === undefined
          ? []
          : [
              look.plate({
                y: byLines((count) => middleOf(count) - plateOf(count) / 2),
                height: byLines(plateOf),
              }),
            ]),
        ...before.map((line) =>
          wordLine(look, {
            id: `mod-line-${line}`,
            visible: `${line} < ${lines} - 1`,
            text: `{slice(item.mods, ${2 * line} * ${each}, ${2 * (line + 1)} * ${each})}`,
            x: pad,
            y: wordY(() => line),
            size,
            align,
          }),
        ),
        wordLine(look, {
          id: 'mod-line-last',
          text: `{slice(item.mods, 2 * ${each} * (${lines} - 1), length(item.mods))}`,
          x: pad,
          y: lastY(wordY),
          size,
          align,
        }),
        wordLine(look, {
          id: 'mod-line-speed',
          visible: rate,
          text: SPEED,
          x: pad,
          y: wordY(foot),
          size,
          align,
        }),
      ],
    },
    {
      type: 'group',
      id: 'mod-icon-lines',
      visible: `${ON_LINES} and item.hasModIcons`,
      x: look.x,
      width: look.width,
      children: [
        ...before.map((line) =>
          iconLine(line, {
            visible: `${line} < ${lines} - 1`,
            y: iconY(() => line),
            from: `item.modStart + ${line} * ${each}`,
            to: `item.modStart + ${line + 1} * ${each}`,
            max: look.lines === 2 ? MOST_ON_LAST_LINE : 2,
          }),
        ),
        iconLine('last', {
          visible: 'true',
          y: lastY(iconY),
          from: `item.modStart + ${each} * (${lines} - 1)`,
          to: 'item.modEnd',
          max: MOST_ON_LAST_LINE,
        }),
        wordLine(look, {
          id: 'mod-icons-speed',
          visible: rate,
          text: SPEED,
          x: 0,
          y: iconY(foot, LINE / 2),
          size: LEAST_SIZE,
          colour: look.speedInk,
          room: look.width,
          align: 'start',
        }),
      ],
    },
  ];
}
