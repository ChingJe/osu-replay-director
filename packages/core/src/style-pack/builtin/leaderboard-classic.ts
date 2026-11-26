import { BOARD_VARS, ORDER_PARAM, SHORT_NAME, boardRoot, rowsParam } from './leaderboard-shared.ts';
import { builtinManifest } from './shared.ts';
import type { StyleNode } from '../types.ts';

/** The layout in pixels: a row's height and the gap between rows, its corners and its margins. */
const ROW = { height: 40, gap: 4, radius: 8, padding: 10, rankWidth: 34, columnGap: 8 } as const;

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

/**
 * The beatmap's live leaderboard: a few rows of the website's scores with the play being shown
 * among them, highlighted. Each row has the rank, the name and the pp (or the score, by the
 * board's order). A row that changes place glides there over 300 ms from when its place changed.
 */
export const LEADERBOARD_CLASSIC = builtinManifest({
  styleId: 'leaderboard.classic',
  type: 'leaderboard',
  name: 'Classic',
  description: 'The leaderboard around the play being shown, rows gliding to their new places.',
  box: { width: 280, height: 216 },
  place: { x: 24, y: 290 },
  params: [rowsParam(5), ORDER_PARAM],
  vars: BOARD_VARS,
  root: boardRoot([
    {
      type: 'repeat',
      id: 'rows',
      each: 'var(--shown)',
      max: 10,
      key: "item.live ? 'live' : item.name",
      move: { duration: `${MOVE_MS}ms`, easing: 'out-cubic' },
      item: {
        type: 'group',
        id: 'row',
        y: `slot * ${ROW.height + ROW.gap}`,
        width: 'box.width',
        height: ROW.height,
        children: [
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
          rowText('rank', "{item.rank == null ? '-' : '#' + item.rank.text}", {
            x: ROW.padding,
            size: 17,
            weight: 700,
            tint: ROW_TINT,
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
        ],
      },
    },
  ]),
});
