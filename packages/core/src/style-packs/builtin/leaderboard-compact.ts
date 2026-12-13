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
  MODS_TEXT_FLOOR,
  ORDER_PARAM,
  ROW_MODS_SHOWN,
  SIZE_PARAM,
  NAME_TEXT,
  TEXT_GAP,
  boardRoot,
  endsBefore,
  rankRoom,
  rowsParam,
  valueColumn,
  valueLimit,
} from './leaderboard-shared.ts';
import {
  SECONDARY_TEXT,
  SHOW_MODS_PARAM,
  builtinManifest,
  plateNodes,
  themeLabel,
} from './shared.ts';
import { modIconsGroup } from './sets/mod-icons.ts';
import type { StyleNode } from '../types.ts';

/** The layout in pixels: a row's height at most, the margins, the name's place, the unit's gap. */
const ROW = { height: 30, padding: 10, nameX: 34, unitGap: 4, inset: 4, mark: 3 } as const;

/**
 * How wide the rank may be: ranks of one and two digits never fill it. A rank of three digits is
 * squeezed to `RANK_TIGHT_WIDTH`, which leaves 6 px before the name.
 */
const RANK_MAX_WIDTH = 22;
const RANK_TIGHT_WIDTH = ROW.nameX - ROW.padding - 6;

/** The width the names start and the value ends at: the room of both of them. */
const TEXT_ROOM = `box.width - ${ROW.padding} - ${ROW.nameX}`;

/**
 * A row's mods stand in a column of their own before the value, `width` wide and right-aligned:
 * written in small type, squeezed in width to it and then cut, or as the skin's icons,
 * `iconHeight` high, laid over each other past it. They end `gap` before the value.
 */
const MODS = { size: 12, width: 44, iconHeight: 14, gap: 8 } as const;

/**
 * The mods' column with the room after it that, with the row's gap, makes their gap to the value.
 */
const MODS_COLUMN = MODS.width + MODS.gap - ROW.unitGap;

/**
 * The mods of a row before its value. A row without mods draws nothing here, so its name ends as
 * far before the value as it did before the mods existed.
 */
function modsLead(): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'mods-column',
      visible: ROW_MODS_SHOWN,
      width: MODS_COLUMN,
      height: 'var(--rowHeight)',
      children: [
        {
          ...themeLabel({
            id: 'mods',
            text: '{item.mods}',
            y: 'var(--middle)',
            size: MODS.size,
            fitsSpacing: true,
          }),
          visible: 'item.hasModIcons != true',
          x: MODS.width,
          align: 'right',
          maxWidth: MODS.width,
          shrink: 'x',
          minShrink: MODS_TEXT_FLOOR,
          overflow: 'ellipsis',
        },
        modIconsGroup({
          x: 0,
          y: `var(--middle) - ${MODS.iconHeight / 2}`,
          column: MODS.width,
          height: MODS.iconHeight,
          iconHeight: MODS.iconHeight,
          align: 'end',
          badge: {
            fill: 'alpha(theme.text, 0.18)',
            text: (spec) => ({
              type: 'text',
              id: spec.id,
              text: spec.text,
              x: spec.x,
              y: spec.y,
              align: 'center',
              valign: 'middle',
              font: 'theme.numbers',
              size: 9,
              weight: 800,
              maxWidth: spec.maxWidth,
              shrink: 'both',
              colour: 'theme.text',
            }),
          },
        }),
      ],
    },
  ];
}

/** What a row holds: the live row's tint and bar, the rank, the name, the mods and the value. */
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
      // Ends before the value, never cut, and before the mods' column when the row has one.
      ...endsBefore(
        'value',
        `${ROW_MODS_SHOWN} ? ${TEXT_GAP + MODS_COLUMN + ROW.unitGap} : ${TEXT_GAP}`,
      ),
    },
    valueColumn({
      right: `box.width - ${ROW.padding}`,
      gap: ROW.unitGap,
      lead: modsLead(),
      maxWidth: valueLimit(TEXT_ROOM),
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
 * Thin rows of rank, name and pp (or score) on the theme's plate, the row's mods in a column before
 * the value (`Show mods`); the live row tinted with the highlight colour and marked by a bar on its
 * left. Rows get less high when many are shown.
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
    SHOW_MODS_PARAM,
  ],
  vars: {
    ...BOARD_VARS,
    listRows: LIST_ROWS,
    rowHeight: `min(${ROW.height}, (box.height - ${2 * ROW.inset}) / var(--rows))`,
    text: 'min(18, round(var(--rowHeight) * 0.6))',
    middle: 'var(--rowHeight) / 2',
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
