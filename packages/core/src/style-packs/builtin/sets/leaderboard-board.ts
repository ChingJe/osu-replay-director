import type { StyleNode, StyleParam } from '../../types.ts';
import { BOARD_VARS, ORDER_PARAM, rowsParam } from '../leaderboard-shared.ts';
import { PP_GLIDE } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/**
 * A row's total score in millions, whatever the board is sorted by (`—` when the row has none).
 * Reads `item.score.total`, so the packs that use it are of format version 2.
 */
export const TOTAL_SCORE =
  "{item.score.total == null ? '—' : fixed(item.score.total / 1000000, 1) + 'M'}";

/** The format version of the packs that read `item.score.total`. */
export const TOTAL_SCORE_FORMAT_VERSION = 2;

/** The options of a set's leaderboard: the rows, the order, the pictures when it has any, the footer. */
export function boardParams(pictures: boolean): StyleParam[] {
  return [
    rowsParam(8, 12),
    ORDER_PARAM,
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
    { key: 'footer', kind: 'boolean', label: 'Sort order footer', default: true },
  ];
}

/**
 * The variables every set's leaderboard has: the rows shown, the pp as it glides, and how a row
 * is shrunk (about its top left corner) when the rows would not fit the box.
 */
export function boardVars(tokens: SetTokens): Record<string, string> {
  const { row, footer } = tokens.leaderboard;
  return {
    shown: BOARD_VARS.shown,
    glide: PP_GLIDE,
    footerHeight: `var(--footer) ? ${footer} : 0`,
    // A row is as high as it is at full size, or less when the rows would not fit the box.
    rowHeight: `min(${row.height}, (box.height - var(--footerHeight)) / var(--rows))`,
    shrink: `min(1, var(--rowHeight) / ${row.height})`,
    contentWidth: `${row.width} / var(--shrink)`,
    contentTop: `(var(--rowHeight) - ${row.height} * var(--shrink)) / 2`,
  };
}

/** The rows: one group for each, which glides to its place when a rank changes. */
export function boardRows(rowChildren: readonly StyleNode[]): StyleNode {
  return {
    type: 'repeat',
    id: 'rows',
    each: 'var(--shown)',
    max: 12,
    key: "item.live ? 'live' : item.name",
    move: { duration: '300ms', easing: 'out-cubic' },
    item: {
      type: 'group',
      id: 'row',
      y: 'slot * var(--rowHeight)',
      width: 'box.width',
      height: 'var(--rowHeight)',
      children: [...rowChildren],
    },
  };
}

/**
 * The pp of the play's row as the pp element writes it, so that the two always show the same
 * number. The rows are still ranked by the pp itself (the order comes with the list): for a
 * moment after a rise the row can be above a rival whose number is higher than its own, which
 * reads as a motion catching up with an event, not as a mistake.
 */
export const GLIDING_PP = 'item.live ? (var(--glide) ?? item.pp) : item.pp';
