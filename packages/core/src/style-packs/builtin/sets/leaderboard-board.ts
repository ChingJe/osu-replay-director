import type { StyleNode, StyleParam } from '../../types.ts';
import {
  BOARD_VARS,
  ORDER_PARAM,
  SIZE_PARAM,
  TEXT_GAP,
  boardRoot,
  endsBefore,
  rowsParam,
} from '../leaderboard-shared.ts';
import {
  FIXED_TOP,
  FOLLOW_PARAMS,
  LIST_ROWS,
  breakDots,
  followWindow,
} from '../leaderboard-follow.ts';
import { OTHER_ROWS_KEY } from '../../../widgets/leaderboard-other-rows.ts';
import { FIT_WIDTH } from './fit.ts';
import { SET_BOXES } from './geometry.ts';
import { PP_GLIDE } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The board's height in the pack's own pixels (see `fit.ts`). */
const HEIGHT = SET_BOXES.leaderboard.height;

/**
 * How much of a row shows (0–1): the play's row whole, the others as the `Other rows` option
 * says. Written on the part of the row that dims (the whole row, or its text and pictures).
 */
const ROW_OPACITY = `item.live ? 1 : var(--${OTHER_ROWS_KEY}) / 100`;

/** The board's root, as large as the box is at the pack's scale (see `fit.ts`). */
export function setBoardRoot(children: readonly StyleNode[]): StyleNode[] {
  return boardRoot(children, { width: FIT_WIDTH, height: HEIGHT });
}

/**
 * `children` as the part of a row that the `Other rows` option dims, one group so that the row's
 * plates, which stay solid, can stand outside it.
 */
export function dimmedPart(children: readonly StyleNode[]): StyleNode {
  return { type: 'group', id: 'others', opacity: ROW_OPACITY, children: [...children] };
}

/**
 * A row's total score as the rows write it, whatever the board is sorted by (`—` when the row has
 * none): `99.9M` below 100 million, `215M` from there and `2.15B` from a billion, so that the
 * largest a score can be (2,147,483,647) is five characters, like the usual ones. Reads
 * `item.score.total`, so the packs that use it are of format version 2.
 */
export const TOTAL_SCORE =
  "{item.score.total == null ? '—' : item.score.total >= 999500000 ? fixed(item.score.total / 1000000000, 2) + 'B' : item.score.total >= 99950000 ? fixed(item.score.total / 1000000, 0) + 'M' : fixed(item.score.total / 1000000, 1) + 'M'}";

/**
 * A row's name at `nameX`: it ends before the pp as drawn, and gives way to it down to 15 of the
 * widest letters. The name of the play's row leaves a fixed `reserved` px at the content's right
 * edge instead, so that it keeps one size while the pp grows: its negative gap puts the limit the
 * pp sets past the content.
 */
export function nameBeforePp(nameX: number | string, reserved: number | string) {
  return {
    ...endsBefore('pp', `item.live ? -var(--contentWidth) : ${TEXT_GAP}`),
    maxWidth: `var(--contentWidth) - (item.live ? ${reserved} + ${nameX} : 0)`,
    minShrink: 0.3,
  };
}

/**
 * The room of a pp of four digits (with the thousands separator) beside the name of the play's
 * row, with its `pp` unit when `unit`, by the size it is written in.
 */
export function ppRoom(size: number, unit: boolean): number {
  return Math.ceil(size * (unit ? 4 : 2.9)) + TEXT_GAP;
}

/**
 * A text that ends before another and the node it ends before, in a group of their own: the group
 * that holds both is laid out twice, so the rest of the row stays out of it.
 */
export function endingPair(id: string, children: readonly [StyleNode, StyleNode]): StyleNode {
  return { type: 'group', id, children: [...children] };
}

/**
 * The options of a set's leaderboard: the rows, the order, how the list follows the play (the
 * list, the player's position, the scroll time), the pictures when it has any, how strongly the
 * other players' rows show (`dimmed`, per cent: the set's own default), the options only this
 * set has (`extra`) and the footer.
 */
export function boardParams(
  pictures: boolean,
  dimmed: number,
  extra: readonly StyleParam[] = [],
): StyleParam[] {
  return [
    rowsParam(8, 12),
    ORDER_PARAM,
    SIZE_PARAM,
    ...FOLLOW_PARAMS,
    ...(pictures
      ? [
          {
            key: 'avatars',
            kind: 'boolean',
            label: 'Profile pictures',
            default: true,
          } satisfies StyleParam,
        ]
      : []),
    {
      key: OTHER_ROWS_KEY,
      kind: 'number',
      label: 'Other rows',
      default: dimmed,
      min: 20,
      max: 100,
      step: 5,
      unit: '%',
      help: 'How strongly the rows of the other players show; 100% leaves them as they are.',
    },
    ...extra,
    { key: 'footer', kind: 'boolean', label: 'Sort order footer', default: true },
  ];
}

/**
 * The variables every set's leaderboard has: the rows shown, how many rows high the list is (the
 * window's, or the fixed rows'), the pp as it glides, and how a row is shrunk (about its top left
 * corner) when the rows would not fit the box.
 */
export function boardVars(tokens: SetTokens): Record<string, string> {
  const { row, footer } = tokens.leaderboard;
  return {
    shown: BOARD_VARS.shown,
    listRows: LIST_ROWS,
    glide: PP_GLIDE,
    footerHeight: `var(--footer) ? ${footer} : 0`,
    // A row is as high as it is at full size, or less when the rows would not fit the box.
    rowHeight: `min(${row.height}, (${HEIGHT} - var(--footerHeight)) / var(--rows))`,
    shrink: `min(1, var(--rowHeight) / ${row.height})`,
    // The content has the box's width less the margins the tokens leave, whatever the box's width.
    contentWidth: `(${FIT_WIDTH} - ${SET_BOXES.leaderboard.width - row.width}) / var(--shrink)`,
    contentTop: `(var(--rowHeight) - ${row.height} * var(--shrink)) / 2`,
  };
}

/**
 * The group a row's content is drawn in: the width the box leaves it, in the middle of the row's
 * height, and shrunk about its top left corner when the rows are (`boardVars`).
 */
export function rowContent(tokens: SetTokens, children: StyleNode[]): StyleNode {
  const { row } = tokens.leaderboard;
  return {
    type: 'group',
    id: 'content',
    x: row.left,
    y: 'var(--contentTop)',
    width: 'var(--contentWidth)',
    height: row.height,
    scale: 'var(--shrink)',
    origin: [0, 0],
    children,
  };
}

/**
 * The rows: the first rows of the list (the `List` option's fixed top), one group for each that
 * glides to its place when a rank changes, and the window onto the whole list that follows the
 * play. `rowChildren` is what a row holds; `dots` places the dots of the break in the window.
 */
export function boardRows(
  rowChildren: readonly StyleNode[],
  dots: {
    readonly left: number;
    readonly height: number;
    readonly x: number | string;
    readonly colour: string;
  },
): StyleNode[] {
  return [
    {
      type: 'repeat',
      id: 'rows',
      visible: FIXED_TOP,
      each: 'var(--shown)',
      max: 12,
      key: "item.live ? 'live' : item.name",
      move: { duration: '300ms', easing: 'out-cubic' },
      item: {
        type: 'group',
        id: 'row',
        y: 'slot * var(--rowHeight)',
        width: FIT_WIDTH,
        height: 'var(--rowHeight)',
        children: [...rowChildren],
      },
    },
    followWindow({
      window: { width: FIT_WIDTH, height: 'follow.height * var(--rowHeight)' },
      row: {
        y: 'item.slot * var(--rowHeight)',
        width: FIT_WIDTH,
        height: 'var(--rowHeight)',
      },
      rowChildren,
      // The break takes the row's place; its content is at the same offset in it as a row's.
      dots: breakDots({
        ...dots,
        top: 'follow.gap.slot * var(--rowHeight) + var(--contentTop)',
        width: 'var(--contentWidth)',
        scale: 'var(--shrink)',
      }),
    }),
  ];
}

/**
 * The pp of the play's row as the pp element writes it, so that the two always show the same
 * number. The rows are still ranked by the pp itself (the order comes with the list): for a
 * moment after a rise the row can be above a rival whose number is higher than its own, which
 * reads as a motion catching up with an event, not as a mistake.
 */
export const GLIDING_PP = 'item.live ? (var(--glide) ?? item.pp) : item.pp';
