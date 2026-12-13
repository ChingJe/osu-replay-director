import {
  FIXED_TOP,
  FOLLOW_DECLARATION,
  FOLLOW_PARAMS,
  LIST_ROWS,
  breakDots,
  followWindow,
} from './leaderboard-follow.ts';
import {
  BOARD_VARS,
  ORDER_PARAM,
  SIZE_PARAM,
  NAME_TEXT,
  boardRoot,
  nameFit,
  rankRoom,
  rowsParam,
  valueColumn,
  unitVar,
  valueFit,
} from './leaderboard-shared.ts';
import { SECONDARY_TEXT, builtinManifest, plateNodes, themeLabel } from './shared.ts';
import type { StyleNode } from '../types.ts';

/** The layout in pixels: a row's height at most, the margins, the name's place, the unit's gap. */
const ROW = { height: 30, padding: 10, nameX: 34, unitGap: 4, inset: 4, mark: 3 } as const;

/**
 * How wide the rank may be: ranks of one and two digits never fill it. A rank of three digits is
 * squeezed to `RANK_TIGHT_WIDTH`, which leaves 6 px before the name.
 */
const RANK_MAX_WIDTH = 22;
const RANK_TIGHT_WIDTH = ROW.nameX - ROW.padding - 6;

/** The gap between the name and the value that follows it, in pixels. */
const NAME_GAP = 8;

/** The room of the unit: its gap and the width of its two letters (11 px high). */
const UNIT_ROOM = ROW.unitGap + 16;

/** The width the names start and the value ends at: the room of both of them. */
const TEXT_ROOM = `box.width - ${ROW.padding} - ${ROW.nameX}`;

/**
 * The value and its unit have at most this share of the room the row leaves the texts, so that a
 * name of the widest letters of the real fonts (a capital W is about 0.86 of its size wide) keeps
 * more than half its size beside a score of ten digits.
 */
const VALUE_SHARE = 0.45;

const VALUE = valueFit({
  size: 'var(--text)',
  room: `(${TEXT_ROOM}) * ${VALUE_SHARE}`,
});

/** What a row holds: the live row's tint and bar, the rank, the name and the value. */
function rowChildren(): StyleNode[] {
  return [
    {
      type: 'rect',
      id: 'tint',
      visible: 'item.live',
      width: 'box.width',
      height: 'var(--rowHeight)',
      fill: 'alpha(var(--highlight), 0.14)',
    },
    {
      type: 'rect',
      id: 'mark',
      visible: 'item.live',
      width: ROW.mark,
      height: 'var(--rowHeight)',
      fill: 'var(--highlight)',
    },
    {
      ...themeLabel({
        id: 'rank',
        text: '{item.rank.text}',
        y: 'var(--middle)',
        size: 11,
        fitsSpacing: true,
      }),
      x: ROW.padding,
      maxWidth: rankRoom(RANK_MAX_WIDTH, RANK_TIGHT_WIDTH),
    },
    {
      type: 'text',
      id: 'name',
      text: NAME_TEXT,
      x: ROW.nameX,
      y: 'var(--middle)',
      valign: 'middle',
      font: 'theme.numbers',
      size: 'var(--text)',
      weight: 600,
      // White text tinted, as the drawing it replaces coloured it.
      colour: '#ffffff',
      tint: `item.live ? theme.text : ${SECONDARY_TEXT}`,
      // Shrunk to what the value leaves of the row, never cut.
      ...nameFit(`max(8, (${TEXT_ROOM}) - (${VALUE.taken}) - ${NAME_GAP})`),
    },
    valueColumn({
      right: `box.width - ${ROW.padding}`,
      gap: ROW.unitGap,
      maxWidth: VALUE.maxWidth,
      value: {
        type: 'text',
        text: '',
        y: 'var(--middle)',
        valign: 'middle',
        font: 'theme.numbers',
        size: 'var(--text)',
        weight: 600,
        colour: 'theme.text',
      },
      unit: themeLabel({
        id: 'unit',
        text: 'pp',
        y: 'var(--middle) + (var(--text) - 11) * 0.22',
        size: 11,
      }),
    }),
  ];
}

/**
 * Thin rows of rank, name and pp (or score) on the theme's plate; the live row tinted with the
 * highlight colour and marked by a bar on its left. Rows get less high when many are shown.
 */
export const LEADERBOARD_COMPACT = builtinManifest({
  styleId: 'leaderboard.compact',
  type: 'leaderboard',
  follow: FOLLOW_DECLARATION,
  name: 'Compact rows',
  description: 'Thin rows of rank, name and pp, the play being shown highlighted.',
  box: { width: 300, height: 230 },
  place: { x: 24, y: 290 },
  params: [
    rowsParam(7),
    ORDER_PARAM,
    SIZE_PARAM,
    ...FOLLOW_PARAMS,
    { key: 'highlight', kind: 'colour', label: 'Highlight', default: 'accent' },
  ],
  vars: {
    ...BOARD_VARS,
    listRows: LIST_ROWS,
    rowHeight: `min(${ROW.height}, (box.height - ${2 * ROW.inset}) / var(--rows))`,
    text: 'min(18, round(var(--rowHeight) * 0.6))',
    middle: 'var(--rowHeight) / 2',
    unit: unitVar(UNIT_ROOM),
  },
  root: boardRoot([
    ...plateNodes(undefined, {
      width: 'box.width',
      height: `var(--listRows) * var(--rowHeight) + ${2 * ROW.inset}`,
    }),
    {
      type: 'repeat',
      id: 'rows',
      visible: FIXED_TOP,
      each: 'var(--shown)',
      max: 10,
      item: {
        type: 'group',
        id: 'row',
        y: `${ROW.inset} + index * var(--rowHeight)`,
        width: 'box.width',
        height: 'var(--rowHeight)',
        children: rowChildren(),
      },
    },
    followWindow({
      window: { y: ROW.inset, width: 'box.width', height: 'follow.height * var(--rowHeight)' },
      row: { y: 'item.slot * var(--rowHeight)', width: 'box.width', height: 'var(--rowHeight)' },
      rowChildren: rowChildren(),
      // The break stands where the names start.
      dots: breakDots({
        left: 0,
        top: 'follow.gap.slot * var(--rowHeight)',
        width: 'box.width',
        height: 'var(--rowHeight)',
        x: ROW.nameX,
        colour: 'theme.muted',
      }),
    }),
  ]),
});
