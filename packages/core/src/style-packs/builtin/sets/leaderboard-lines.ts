import type { StyleNode, StylePackManifest } from '../../types.ts';
import { MODS_TEXT_FLOOR, NAME_TEXT, rankRoom } from '../leaderboard-shared.ts';
import { boxAndPlace } from './geometry.ts';
import {
  GLIDING_PP,
  TOTAL_SCORE,
  boardParams,
  boardRows,
  boardVars,
  dimmedPart,
  endingPair,
  nameBeforePp,
  ppRoom,
  setBoardRoot,
  rowContent,
} from './leaderboard-board.ts';
import { FOLLOW_DECLARATION } from '../leaderboard-follow.ts';
import { OTHER_ROWS_KEY } from '../../../widgets/leaderboard-other-rows.ts';
import { MODS_ON_ONE_LINE, ONE_LINE_OF_MODS, modLines } from './leaderboard-mods.ts';
import { modIconsGroup } from './mod-icons.ts';
import type { ModBadgeLook } from './mod-icons.ts';
import { displayFace, inkMuted, inkText, setLabel, setManifest, setText } from './tokens.ts';
import type { LeaderboardLines } from './leaderboard-tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The width of the column the mods' icons stand in, at the right end of the row. */
const HAIRLINE_MODS_COLUMN = 32;

/** The letter spacing of the score line, as a share of the theme's. */
const DETAILS_TRACKING = 0.4;

/** The ink of a row, and the accent for the play's. */
function rowInk(tokens: SetTokens): { readonly ink: string; readonly muted: string } {
  return {
    ink: `item.live ? theme.accent : ${inkText(tokens)}`,
    muted: `item.live ? theme.accent : ${inkMuted(tokens)}`,
  };
}

/** One row's content at full size, in a group the row shrinks when many rows are shown. */
function content(tokens: SetTokens, shape: LeaderboardLines): StyleNode {
  const { row, upper, lower } = tokens.leaderboard;
  const { ink, muted } = rowInk(tokens);
  const right = (from: number): string => `var(--contentWidth) - ${from}`;
  const small = (spec: Parameters<typeof setLabel>[1]): StyleNode =>
    setLabel(tokens, {
      shrink: 'both',
      fitsSpacing: true,
      ...spec,
      colour: spec.colour ?? muted,
    });
  const modBadge: ModBadgeLook = {
    fill: 'alpha(theme.text, 0.14)',
    text: (spec) =>
      setText(tokens, {
        ...spec,
        align: 'center',
        size: 10,
        weight: 800,
        shrink: 'both',
        colour: inkMuted(tokens),
      }),
  };
  return rowContent(tokens, [
    dimmedPart([
      {
        type: 'rect',
        id: 'mark',
        visible: 'item.live',
        x: shape.dash.x,
        y: (row.height - shape.dash.height) / 2,
        width: shape.dash.width,
        height: shape.dash.height,
        fill: 'theme.accent',
      },
      setText(tokens, {
        id: 'rank',
        text: '{item.rank.text}',
        x: shape.rank.x,
        y: row.height / 2,
        align: 'center',
        size: shape.rank.size,
        weight: 400,
        colour: ink,
        // The rank is fainter than the rest of its row: half, as the other rows show, so that
        // its own share is what is left of half after the row's (nothing when they are whole).
        opacity: `item.live ? 1 : min(1, 0.5 / (var(--${OTHER_ROWS_KEY}) / 100))`,
        maxWidth: rankRoom(shape.rank.maxWidth, shape.rank.tightWidth),
        ...displayFace(tokens),
      }),
      endingPair('name-line', [
        setText(tokens, {
          id: 'name',
          text: NAME_TEXT,
          x: shape.nameX,
          y: upper,
          size: shape.nameSize,
          weight: shape.nameWeight,
          colour: ink,
          ...nameBeforePp(shape.nameX, shape.fromRight.pp + ppRoom(shape.ppSize, false)),
        }),
        setText(tokens, {
          id: 'pp',
          // The play's row writes the gliding pp of the pp element.
          text: `{item.pp == null ? '—' : thousands(${GLIDING_PP})}`,
          x: right(shape.fromRight.pp),
          y: upper,
          align: 'right',
          size: shape.ppSize,
          weight: tokens.numberWeight,
          colour: ink,
          tabular: true,
        }),
      ]),
      {
        type: 'group',
        id: 'details',
        x: shape.nameX,
        height: 2 * lower,
        hug: true,
        origin: [0, '50%'],
        fitWidth: shape.detailsWidth,
        layout: { direction: 'row', gap: 12 },
        children: [
          small({
            id: 'score',
            text: TOTAL_SCORE,
            y: lower,
            tracking: DETAILS_TRACKING,
          }),
          small({
            id: 'combo',
            text: "{thousands(item.combo.max) + 'x'}",
            y: lower,
            tracking: DETAILS_TRACKING,
          }),
          small({
            id: 'misses',
            visible: 'item.count.miss > 0',
            text: '{item.count.miss} miss',
            y: lower,
            colour: 'theme.accent',
            tracking: DETAILS_TRACKING,
          }),
        ],
      },
      small({
        id: 'accuracy',
        text: '{item.accuracy.text}%',
        x: right(shape.fromRight.pp),
        y: lower,
        align: 'right',
      }),
      modIconsGroup({
        x: right(HAIRLINE_MODS_COLUMN),
        y: 0,
        column: HAIRLINE_MODS_COLUMN,
        height: row.height,
        visible: `item.hasModIcons and ${ONE_LINE_OF_MODS}`,
        max: MODS_ON_ONE_LINE,
        badge: modBadge,
      }),
      small({
        id: 'mods',
        visible: `item.mods != '' and item.hasModIcons != true and ${ONE_LINE_OF_MODS}`,
        text: '{item.mods}',
        x: right(shape.fromRight.mods),
        y: row.height / 2,
        align: 'right',
        // The mods stand between the pp column's right edge and the content's, squeezed in width to fit (a long combination is squeezed down to the floor, then cut with an ellipsis, so that its letters keep their height).
        maxWidth: shape.fromRight.pp - shape.fromRight.mods - 4,
        shrink: 'x',
        minShrink: MODS_TEXT_FLOOR,
        overflow: 'ellipsis',
      }),
      ...modLines({
        x: right(HAIRLINE_MODS_COLUMN),
        width: HAIRLINE_MODS_COLUMN,
        inner: shape.fromRight.pp - shape.fromRight.mods - 4,
        align: 'right',
        lines: 4,
        middle: 23,
        size: tokens.ramp.label,
        text: ({ size, ...spec }) => ({ ...small({ ...spec, fitsSpacing: false }), size }),
        iconsHeight: 41,
        badge: modBadge,
        speedInk: muted,
      }),
    ]),
  ]);
}

/**
 * The live leaderboard as rows of text on nothing: the rank in the display face, the name with
 * the score, combo and misses under it, the pp with the accuracy under it and the mods. The play
 * being shown is written in the accent with a dash before it. Rows glide when a rank changes,
 * and the footer says how the board is sorted.
 */
export function leaderboardLines(tokens: SetTokens, shape: LeaderboardLines): StylePackManifest {
  const { footer, row } = tokens.leaderboard;
  return setManifest(tokens, 'leaderboard', {
    follow: FOLLOW_DECLARATION,
    description: 'Rows of text with the rank, the name, the pp and the accuracy, on nothing.',
    ...boxAndPlace('leaderboard'),
    params: boardParams(false, tokens.leaderboard.otherRows),
    vars: boardVars(tokens),
    root: setBoardRoot([
      ...boardRows([content(tokens, shape)], {
        left: row.left,
        height: row.height,
        x: shape.nameX,
        colour: inkMuted(tokens),
      }),
      setText(tokens, {
        id: 'footer',
        visible: 'var(--footer) and leaderboard.order != null',
        text: 'sorted by {leaderboard.order}',
        x: shape.footerX,
        y: `var(--listRows) * var(--rowHeight) + ${footer / 2}`,
        size: shape.footerSize,
        weight: 400,
        colour: inkMuted(tokens),
        ...displayFace(tokens),
      }),
    ]),
  });
}
