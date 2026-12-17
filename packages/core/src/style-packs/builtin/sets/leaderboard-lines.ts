import type { StyleNode, StylePackManifest } from '../../types.ts';
import { MODS_TEXT_FLOOR, NAME_TEXT, nameFit, rankRoom } from '../leaderboard-shared.ts';
import { boxAndPlace } from './geometry.ts';
import {
  GLIDING_PP,
  TOTAL_SCORE,
  boardParams,
  boardRows,
  boardVars,
  dimmedPart,
  setBoardRoot,
  ppRoom,
} from './leaderboard-board.ts';
import { FOLLOW_DECLARATION } from '../leaderboard-follow.ts';
import { OTHER_ROWS_KEY } from '../../../widgets/leaderboard-other-rows.ts';
import { modIconsGroup } from './mod-icons.ts';
import { displayFace, inkMuted, inkText, setLabel, setManifest, setText } from './tokens.ts';
import type { LeaderboardLines } from './leaderboard-tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The width of the column the mods' icons stand in, at the right end of the row. */
const HAIRLINE_MODS_COLUMN = 32;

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
  // The three parts of the score line share the room that is left of the gaps between them, and
  // are squeezed to their shares when a large combo or many misses would reach the accuracy.
  const detailsGap = 12;
  const texts = shape.detailsWidth - 2 * detailsGap;
  const small = (spec: Parameters<typeof setLabel>[1]): StyleNode =>
    setLabel(tokens, { shrink: 'both', ...spec, colour: spec.colour ?? muted, fitsSpacing: true });
  return {
    type: 'group',
    id: 'content',
    x: row.left,
    y: 'var(--contentTop)',
    width: 'var(--contentWidth)',
    height: row.height,
    scale: 'var(--shrink)',
    origin: [0, 0],
    children: [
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
        setText(tokens, {
          id: 'name',
          text: NAME_TEXT,
          x: shape.nameX,
          y: upper,
          size: shape.nameSize,
          weight: shape.nameWeight,
          colour: ink,
          // The name ends before the pp, which is at most four digits wide.
          ...nameFit(
            `var(--contentWidth) - ${shape.fromRight.pp} - ${ppRoom(shape.ppSize, false)} - ${shape.nameX} - 8`,
          ),
        }),
        {
          type: 'group',
          id: 'details',
          x: shape.nameX,
          width: `var(--contentWidth) - ${shape.nameX}`,
          layout: { direction: 'row', gap: detailsGap, align: 'start' },
          children: [
            small({
              id: 'score',
              text: TOTAL_SCORE,
              y: lower,
              maxWidth: texts * 0.31,
            }),
            small({
              id: 'combo',
              text: "{thousands(item.combo.max) + 'x'}",
              y: lower,
              maxWidth: texts * 0.36,
            }),
            small({
              id: 'misses',
              visible: 'item.count.miss > 0',
              text: '{item.count.miss} miss',
              y: lower,
              colour: 'theme.accent',
              maxWidth: texts * 0.33,
            }),
          ],
        },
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
          badge: {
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
          },
        }),
        small({
          id: 'mods',
          visible: "item.mods != '' and item.hasModIcons != true",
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
      ]),
    ],
  };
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
