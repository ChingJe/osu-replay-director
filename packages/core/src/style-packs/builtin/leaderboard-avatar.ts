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
  LABEL_CHARACTER_WIDTH,
  NAME_TEXT,
  boardRoot,
  nameFit,
  rowsParam,
  valueColumn,
  unitVar,
  valueFit,
  widestOf,
} from './leaderboard-shared.ts';
import {
  PLACEHOLDER_TONES,
  builtinManifest,
  cornerMarks,
  plateNodes,
  standInPicture,
  themeLabel,
} from './shared.ts';
import { modIconsGroup } from './sets/mod-icons.ts';
import type { StyleNode } from '../types.ts';

/** The layout in pixels. */
const ROW = { height: 56, footer: 30, padding: 8, gap: 10, rankWidth: 20, inset: 4 } as const;
const BOX = { width: 340, height: 440 } as const;

/** How wide the rank may be: a rank of three digits is squeezed to it. */
const RANK_MAX_WIDTH = 22;

/** Where the picture starts: after the rank. */
const AVATAR_X = ROW.padding + ROW.rankWidth + ROW.gap;

/** The row's width inside the plate's margin, and where its right column ends. */
const INNER = BOX.width - 2 * ROW.inset;

/** The height of the icons after the combo: a little more than the line's text. */
const STATS_ICON = 14;

/** How much room the icons after the combo have. */
const STATS_ICONS_ROOM = 100;

/** The gap between a name (or the grade after it) and the value, and the gap before the grade. */
const TEXT_GAP = 8;

/** The room of the unit: its gap and the width of its two letters (11 px high). */
const UNIT_ROOM = 3 + 16;

/** The size of the grade, in px. */
const GRADE_SIZE = 16;

/** Where the texts end on the right, and the room they have from where the name starts. */
const TEXT_END = INNER - ROW.padding;
const TEXT_ROOM = `${TEXT_END} - var(--nameX)`;

/**
 * The value and its unit have at most this share of the room the row leaves the texts, so that a
 * name of the widest letters and its grade keep more than half their size beside a score of ten
 * digits.
 */
const VALUE_SHARE = 0.43;

const VALUE = valueFit({
  size: 20,
  room: `(${TEXT_ROOM}) * ${VALUE_SHARE}`,
});

/** How wide the accuracy at the right end of the second line is, at most (a figure and a percent sign). */
const ACCURACY_WIDTH = widestOf('length(item.accuracy.text) + 1', 12, LABEL_CHARACTER_WIDTH);

/** The room the second line's combo and mods have: what the accuracy leaves of the row. */
const STATS_ROOM = `max(8, ${TEXT_ROOM} - (${ACCURACY_WIDTH}) - ${TEXT_GAP})`;

/**
 * The combo with the icons of the row's mods after it, in place of the line with the mods
 * written (for a row whose mods are icons): the combo's text, then the icons, on the line the text
 * stands on.
 */
function statsWithIcons(): StyleNode {
  return {
    type: 'group',
    id: 'stats-icons',
    visible: 'var(--stats) and item.hasModIcons',
    x: 'var(--nameX)',
    y: `var(--middle) + 12 - ${STATS_ICON / 2}`,
    height: STATS_ICON,
    hug: true,
    layout: { direction: 'row', gap: 6 },
    children: [
      {
        ...themeLabel({
          id: 'stats-combo',
          text: "{thousands(item.combo.max) + 'x'}",
          y: STATS_ICON / 2,
          size: 12,
        }),
      },
      modIconsGroup({
        x: 0,
        y: 0,
        column: STATS_ICONS_ROOM,
        height: STATS_ICON,
        iconHeight: STATS_ICON,
        visible: 'true',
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
  };
}

/** A row's picture: a stand-in on a tone of the name, the initial, and the profile picture. */
function pictureNodes(): StyleNode {
  return {
    type: 'group',
    id: 'picture',
    visible: 'var(--avatar)',
    x: AVATAR_X,
    y: 'var(--middle) - var(--side) / 2',
    width: 'var(--side)',
    height: 'var(--side)',
    children: standInPicture({
      avatar: 'item.avatar',
      side: 'var(--side)',
      radius: 2,
      fill: `pick(mod(hash(item.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`,
      initial: {
        type: 'text',
        id: 'initial',
        visible: 'item.avatar == null',
        text: "{initial(item.name) ?? '?'}",
        x: 'var(--side) / 2',
        y: 'var(--side) / 2',
        align: 'center',
        valign: 'middle',
        font: 'theme.numbers',
        size: 'round(var(--side) * 0.4)',
        weight: 600,
        colour: 'theme.text',
        opacity: 0.8,
      },
    }),
  };
}

/** What a row holds: the lift and the corner marks of the live row, the rank, the picture, the texts. */
function rowChildren(): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'live',
      visible: 'item.live',
      y: 1,
      width: INNER,
      height: 'var(--rowHeight) - 2',
      children: [
        {
          type: 'rect',
          id: 'lift',
          width: INNER,
          height: 'var(--rowHeight) - 2',
          radius: 2,
          fill: 'mix(theme.surfaceSolid, theme.text, 0.08)',
        },
        ...cornerMarks({
          width: INNER,
          height: 'var(--rowHeight) - 2',
          length: 12,
          stroke: 2,
          colour: 'theme.accent',
        }),
      ],
    },
    {
      ...themeLabel({
        id: 'rank',
        text: "{item.rank == null ? '—' : pad(item.rank, 2)}",
        y: 'var(--middle)',
        size: 12,
      }),
      x: ROW.padding,
      maxWidth: RANK_MAX_WIDTH,
    },
    pictureNodes(),
    {
      type: 'group',
      id: 'name-line',
      x: 'var(--nameX)',
      width: INNER,
      layout: { direction: 'row', gap: 8 },
      children: [
        {
          type: 'text',
          id: 'name',
          text: NAME_TEXT,
          y: 'var(--top)',
          valign: 'middle',
          font: 'theme.numbers',
          size: 19,
          weight: 600,
          colour: '#ffffff',
          tint: 'item.live ? #ffffff : theme.text',
          // Shrunk to what the grade and the value leave of the row, never cut.
          ...nameFit(
            `max(8, (${TEXT_ROOM}) - (${VALUE.taken}) - ${2 * TEXT_GAP} - (${widestOf('length(item.grade)', GRADE_SIZE)}))`,
          ),
        },
        {
          type: 'text',
          id: 'grade',
          text: '{item.grade}',
          y: 'var(--top) + 1',
          valign: 'middle',
          font: 'theme.numbers',
          size: 16,
          weight: 600,
          colour: '#ffffff',
          tint: 'item.grade.colour',
        },
      ],
    },
    {
      ...themeLabel({
        id: 'stats',
        text: "{thousands(item.combo.max) + 'x' + (item.mods == '' ? '' : ' · ' + item.mods)}",
        y: 'var(--middle) + 12',
        size: 12,
        fitsSpacing: true,
      }),
      visible: 'var(--stats) and item.hasModIcons != true',
      x: 'var(--nameX)',
      ...nameFit(STATS_ROOM),
    },
    statsWithIcons(),
    valueColumn({
      right: INNER - ROW.padding,
      gap: 3,
      maxWidth: VALUE.maxWidth,
      value: {
        type: 'text',
        text: '',
        y: 'var(--top)',
        valign: 'middle',
        font: 'theme.numbers',
        size: 20,
        weight: 600,
        colour: 'theme.text',
      },
      unit: themeLabel({ id: 'unit', text: 'PP', y: 'var(--top) + 2', size: 11 }),
    }),
    {
      ...themeLabel({
        id: 'accuracy',
        text: '{item.accuracy.text}%',
        y: 'var(--middle) + 12',
        size: 12,
        fitsSpacing: true,
      }),
      visible: 'var(--stats)',
      x: INNER - ROW.padding,
      align: 'right',
    },
  ];
}

/**
 * Taller rows of rank, the player's profile picture (their initial on a tone of their name while
 * there is none), the name and grade, the pp (or score) and the accuracy, with the combo and mods
 * under the name; the live row lighter and framed by corner marks; underneath, what the board is
 * sorted by.
 */
export const LEADERBOARD_AVATAR = builtinManifest({
  styleId: 'leaderboard.avatar',
  type: 'leaderboard',
  follow: FOLLOW_DECLARATION,
  name: 'Avatar + grade',
  description: 'Rows with a profile picture, the grade, pp, accuracy, combo and mods.',
  box: BOX,
  place: { x: 6, y: 396 },
  params: [
    rowsParam(7),
    ORDER_PARAM,
    SIZE_PARAM,
    ...FOLLOW_PARAMS,
    { key: 'avatar', kind: 'boolean', label: 'Avatars', default: true },
    { key: 'stats', kind: 'boolean', label: 'Score and combo line', default: true },
    { key: 'footer', kind: 'boolean', label: 'Sort order footer', default: true },
  ],
  vars: {
    ...BOARD_VARS,
    listRows: LIST_ROWS,
    footerHeight: `var(--footer) ? ${ROW.footer} : 0`,
    rowHeight: `min(${ROW.height}, (box.height - ${2 * ROW.inset} - var(--footerHeight)) / var(--rows))`,
    middle: 'var(--rowHeight) / 2',
    side: 'var(--avatar) ? max(0, var(--rowHeight) - 12) : 0',
    // The name starts after the picture, and sits higher when the stats line is under it.
    nameX: `${AVATAR_X} + (var(--avatar) ? var(--side) + ${ROW.gap} : 0)`,
    top: 'var(--stats) ? var(--middle) - 8 : var(--middle)',
    rowsHeight: 'var(--listRows) * var(--rowHeight)',
    unit: unitVar(UNIT_ROOM),
  },
  root: boardRoot([
    ...plateNodes(undefined, {
      width: 'box.width',
      height: `var(--rowsHeight) + var(--footerHeight) + ${2 * ROW.inset}`,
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
        x: ROW.inset,
        y: `${ROW.inset} + index * var(--rowHeight)`,
        width: INNER,
        height: 'var(--rowHeight)',
        children: rowChildren(),
      },
    },
    followWindow({
      window: {
        x: ROW.inset,
        y: ROW.inset,
        width: INNER,
        height: 'follow.height * var(--rowHeight)',
      },
      row: { y: 'item.slot * var(--rowHeight)', width: INNER, height: 'var(--rowHeight)' },
      rowChildren: rowChildren(),
      // The break stands in the column of the pictures, or at the names without them.
      dots: breakDots({
        left: 0,
        top: 'follow.gap.slot * var(--rowHeight)',
        width: INNER,
        height: 'var(--rowHeight)',
        x: 'var(--avatar) ? ' + AVATAR_X + ' + var(--side) / 2 : var(--nameX)',
        colour: 'theme.muted',
      }),
    }),
    {
      ...themeLabel({
        id: 'footer',
        text: 'Sorted by {leaderboard.order}',
        y: `${ROW.inset} + var(--rowsHeight) + ${ROW.footer / 2}`,
        size: 11,
      }),
      visible: 'var(--footer)',
      x: 'box.width / 2',
      align: 'center',
    },
  ]),
});
