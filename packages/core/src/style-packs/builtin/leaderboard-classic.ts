import {
  FIXED_TOP,
  FOLLOW_DECLARATION,
  FOLLOW_PARAMS,
  breakDots,
  followWindow,
} from './leaderboard-follow.ts';
import {
  BOARD_VARS,
  MODS_TEXT_FLOOR,
  NAME_TEXT,
  ORDER_PARAM,
  ROW_MODS_SHOWN,
  SIZE_PARAM,
  SHORT_NAME,
  boardRoot,
  endsBefore,
  rankRoom,
  rowsParam,
} from './leaderboard-shared.ts';
import { SHOW_MODS_PARAM, builtinManifest } from './shared.ts';
import { modIconsGroup } from './sets/mod-icons.ts';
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

/**
 * The gap the name keeps before the value with the mods hidden: so wide a negative gap that it
 * never limits the name, which then is drawn as before the option (cut at its length only).
 */
const UNBOUNDED_GAP = -100_000;

/** Where the name starts: after the rank. */
const NAME_X = ROW.padding + ROW.rankWidth + ROW.columnGap;

/**
 * A row with mods writes them on a second line under the name, in small type: the name moves up
 * from the middle of the row to `nameY` and the mods stand on `y`. A row without mods keeps its
 * name in the middle.
 */
const MODS_LINE = { nameY: 14, y: 30, size: 11, iconHeight: 12, colour: '#a9b2c4' } as const;

/**
 * The room the icons of a row's mods leave the value on their line: as wide as a score of ten
 * digits is drawn in the widest letters, so that the icons, laid over each other past it, never
 * reach the value. (The value cannot be measured here; the mods written as text end before it.)
 */
const VALUE_RESERVE = 120;

/**
 * The mods' line, as text: ends before the value, squeezed in width and then cut with an ellipsis.
 */
function modsText(): StyleNode {
  return rowText('mods', '{item.mods}', {
    visible: `${ROW_MODS_SHOWN} and item.hasModIcons != true`,
    x: NAME_X,
    y: MODS_LINE.y,
    size: MODS_LINE.size,
    weight: 600,
    letterSpacing: 0.4,
    colour: MODS_LINE.colour,
    endBefore: { node: 'value', gap: ROW.columnGap },
    maxWidth: `box.width - ${NAME_X + ROW.padding}`,
    shrink: 'x',
    minShrink: MODS_TEXT_FLOOR,
    overflow: 'ellipsis',
  });
}

/**
 * The mods' line, as the icons of the skin the clip chose (a mod the skin has none for is a small
 * badge).
 */
function modsIcons(): StyleNode {
  return modIconsGroup({
    x: NAME_X,
    y: MODS_LINE.y - MODS_LINE.iconHeight / 2,
    column: `max(1, box.width - ${NAME_X + ROW.padding + ROW.columnGap + VALUE_RESERVE})`,
    height: MODS_LINE.iconHeight,
    iconHeight: MODS_LINE.iconHeight,
    visible: `${ROW_MODS_SHOWN} and item.hasModIcons`,
    badge: {
      fill: 'alpha(#ffffff, 0.16)',
      text: (spec) => ({
        type: 'text',
        id: spec.id,
        text: spec.text,
        x: spec.x,
        y: spec.y,
        align: 'center',
        valign: 'middle',
        font: 'inter',
        size: 8,
        weight: 800,
        maxWidth: spec.maxWidth,
        shrink: 'both',
        colour: MODS_LINE.colour,
      }),
    },
  });
}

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
 * What a row holds: the plate or the live row's fill and frame, the rank, the name, the mods and
 * the value.
 */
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
    // The name stays white on every row; the rank and the value are tinted. With the mods shown it
    // ends before the value and moves up when they are written under it; with them hidden it is
    // drawn as it was before the option, so that the projects made then keep their frames.
    rowText('name', `{var(--showMods) ? ${NAME_TEXT.slice(1, -1)} : ${SHORT_NAME.slice(1, -1)}}`, {
      x: NAME_X,
      y: `${ROW_MODS_SHOWN} ? ${MODS_LINE.nameY} : ${ROW.height / 2}`,
      size: 17,
      weight: 600,
      ...endsBefore('value', `var(--showMods) ? ${ROW.columnGap} : ${UNBOUNDED_GAP}`),
    }),
    modsText(),
    modsIcons(),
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
 * among them, highlighted. Each row has the rank, the name and the pp (or the score, by the board's
 * order), and the row's mods in small type under the name (`Show mods`). By default the list
 * follows the play: the play's row stands on the last row and the list scrolls past it as the play
 * passes scores. With the list at the top, the first rows are drawn instead and a row that changes
 * place glides there over 300 ms from when its place changed.
 */
export const LEADERBOARD_CLASSIC = builtinManifest({
  styleId: 'leaderboard.classic',
  type: 'leaderboard',
  name: 'Classic',
  description: 'The leaderboard around the play being shown, rows gliding to their new places.',
  follow: FOLLOW_DECLARATION,
  box: { width: 280, height: 216 },
  place: { x: 24, y: 290 },
  params: [rowsParam(5), ORDER_PARAM, SIZE_PARAM, ...FOLLOW_PARAMS, SHOW_MODS_PARAM],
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
