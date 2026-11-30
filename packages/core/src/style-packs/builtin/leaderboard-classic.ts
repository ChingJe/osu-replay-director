import {
  FIXED_TOP,
  FOLLOW_DECLARATION,
  FOLLOW_FORMAT_VERSION,
  FOLLOW_PARAMS,
  breakDots,
  followWindow,
} from './leaderboard-follow.ts';
import {
  BOARD_VARS,
  ORDER_PARAM,
  SIZE_PARAM,
  SHORT_NAME,
  boardRoot,
  rankRoom,
  rowsParam,
} from './leaderboard-shared.ts';
import { builtinManifest } from './shared.ts';
import type { StyleNode } from '../types.ts';

/** The layout in pixels: a row's height and the gap between rows, its corners and its margins. */
const ROW = { height: 40, gap: 4, radius: 8, padding: 10, rankWidth: 34, columnGap: 8 } as const;

/** How far a row is from the next: its height and the gap. */
const ROW_STEP = ROW.height + ROW.gap;

/**
 * How wide the rank may be, the `#` included: ranks of one and two digits never fill it. A rank of
 * three digits is squeezed to `RANK_TIGHT_WIDTH`, which leaves 6 px before the name.
 */
const RANK_MAX_WIDTH = 40;
const RANK_TIGHT_WIDTH = ROW.rankWidth + ROW.columnGap - 6;

/** How long a row takes to glide to its new place, real ms. */
const MOVE_MS = 300;

/** A text of a row in Inter, white (tinted for the rows that are not the live one's), in the middle of it. */
function rowText(id: string, text: string, props: Record<string, unknown>): StyleNode {
  return {
    type: 'text',
    id,
    text,
    y: ROW.height / 2,
    valign: 'middle',
    font: 'inter',
    colour: '#ffffff',
    ...props,
  };
}

/** The tint of the rank and the value: white on the live row, light grey on the others. */
const ROW_TINT = 'item.live ? #ffffff : #cfd4de';

/** What a row holds: the plate or the live row's fill and frame, the rank, the name and the value. */
function rowChildren(): StyleNode[] {
  return [
    {
      type: 'rect',
      id: 'plain',
      visible: 'not item.live',
      width: 'box.width',
      height: ROW.height,
      radius: ROW.radius,
      fill: 'alpha(#0c0e14, 0.55)',
    },
    {
      type: 'rect',
      id: 'live-fill',
      visible: 'item.live',
      width: 'box.width',
      height: ROW.height,
      radius: ROW.radius,
      fill: 'alpha(#2e455a, 0.8)',
    },
    {
      // The border runs inside the box, on the path inset by half its width.
      type: 'rect',
      id: 'live-rule',
      visible: 'item.live',
      width: 'box.width',
      height: ROW.height,
      radius: ROW.radius,
      stroke: { width: 2, colour: 'theme.accent' },
    },
    rowText('rank', "{item.rank == null ? '—' : '#' + item.rank.text}", {
      x: ROW.padding,
      size: 17,
      weight: 700,
      tint: ROW_TINT,
      maxWidth: rankRoom(RANK_MAX_WIDTH, RANK_TIGHT_WIDTH),
    }),
    // The name stays white on every row; the rank and the value are tinted.
    rowText('name', SHORT_NAME, {
      x: ROW.padding + ROW.rankWidth + ROW.columnGap,
      size: 17,
      weight: 600,
    }),
    rowText(
      'value',
      "{var(--byPp) ? (item.pp == null ? '—' : thousands(item.pp)) + 'pp' : thousands(item.score)}",
      {
        x: `box.width - ${ROW.padding}`,
        align: 'right',
        size: 15,
        weight: 600,
        tint: ROW_TINT,
      },
    ),
  ];
}

/**
 * The beatmap's live leaderboard: a few rows of the website's scores with the play being shown
 * among them, highlighted. Each row has the rank, the name and the pp (or the score, by the
 * board's order). By default the list follows the play: the play's row stands on the last row and
 * the list scrolls past it as the play passes scores. With the list at the top, the first rows are
 * drawn instead and a row that changes place glides there over 300 ms from when its place changed.
 */
export const LEADERBOARD_CLASSIC = builtinManifest({
  styleId: 'leaderboard.classic',
  type: 'leaderboard',
  name: 'Classic',
  description: 'The leaderboard around the play being shown, rows gliding to their new places.',
  formatVersion: FOLLOW_FORMAT_VERSION,
  follow: FOLLOW_DECLARATION,
  box: { width: 280, height: 216 },
  place: { x: 24, y: 290 },
  params: [rowsParam(5), ORDER_PARAM, SIZE_PARAM, ...FOLLOW_PARAMS],
  vars: BOARD_VARS,
  root: boardRoot([
    {
      type: 'repeat',
      id: 'rows',
      visible: FIXED_TOP,
      each: 'var(--shown)',
      max: 10,
      key: "item.live ? 'live' : item.name",
      move: { duration: `${MOVE_MS}ms`, easing: 'out-cubic' },
      item: {
        type: 'group',
        id: 'row',
        y: `slot * ${ROW_STEP}`,
        width: 'box.width',
        height: ROW.height,
        children: rowChildren(),
      },
    },
    followWindow({
      window: { width: 'box.width', height: `follow.height * ${ROW_STEP} - ${ROW.gap}` },
      row: { y: `item.slot * ${ROW_STEP}`, width: 'box.width', height: ROW.height },
      rowChildren: rowChildren(),
      // The break stands in the column of the ranks.
      dots: breakDots({
        left: 0,
        top: `follow.gap.slot * ${ROW_STEP}`,
        width: 'box.width',
        height: ROW.height,
        x: ROW.padding + ROW.rankWidth / 2,
        colour: '#cfd4de',
      }),
    }),
  ]),
});
