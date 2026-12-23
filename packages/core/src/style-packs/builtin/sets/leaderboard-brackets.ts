/**
 * The leaderboard of a bracket set (`LeaderboardBracket`): rows on thin rules with no plate, the
 * play being shown in brackets and in the accent, the others dimmed.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { NAME_TEXT } from '../leaderboard-shared.ts';
import { FOLLOW_DECLARATION } from '../leaderboard-follow.ts';
import {
  GLIDING_PP,
  TOTAL_SCORE,
  boardParams,
  boardRows,
  boardVars,
  dimmedPart,
  endingPair,
  nameBeforePp,
  setBoardRoot,
  rowContent,
} from './leaderboard-board.ts';
import { FIT_WIDTH } from './fit.ts';
import { SET_BOXES, boxAndPlace } from './geometry.ts';
import { MODS_ON_ONE_LINE, ONE_LINE_OF_MODS, modLines } from './leaderboard-mods.ts';
import { modIconsGroup } from './mod-icons.ts';
import type { ModBadgeLook } from './mod-icons.ts';
import { setLabel, setManifest, setText } from './tokens.ts';
import type { LeaderboardBracket } from './leaderboard-tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The width of the content of a row: the box's, less the margin at either end. */
const CONTENT_WIDTH = (tokens: SetTokens): string =>
  `(${FIT_WIDTH} - ${SET_BOXES.leaderboard.width - tokens.leaderboard.row.width}) / var(--shrink)`;

/** One row's content at full size, in a group the row shrinks when many rows are shown. */
function content(tokens: SetTokens, shape: LeaderboardBracket): StyleNode {
  const { row, upper, lower } = tokens.leaderboard;
  const mute = 'item.live ? theme.accent : theme.muted';
  const name = 'item.live ? theme.accent : theme.text';
  const right = (from: number): string => `var(--contentWidth) - ${from}`;
  const small = (spec: Omit<Parameters<typeof setText>[1], 'size' | 'weight' | 'y'>): StyleNode =>
    setText(tokens, { size: shape.detailsSize, weight: tokens.numberWeight, y: lower, ...spec });
  const mods = shape.modsText;
  const modBadge: ModBadgeLook = {
    fill: shape.modBadge.fill,
    text: (spec) =>
      setText(tokens, {
        ...spec,
        align: 'center',
        size: shape.modBadge.size,
        weight: shape.modBadge.weight,
        shrink: 'both',
        colour: shape.modBadge.ink,
      }),
  };
  return rowContent(tokens, [
    brackets('live-frame', {
      visible: 'item.live',
      x: -shape.frameMargin,
      y: shape.frameInset.top,
      width: `var(--contentWidth) + ${2 * shape.frameMargin}`,
      height: row.height - shape.frameInset.top - shape.frameInset.bottom,
      arm: shape.arm,
      stroke: shape.stroke,
    }),
    {
      type: 'rect',
      id: 'rule',
      y: row.height - shape.rule.height,
      width: 'var(--contentWidth)',
      height: shape.rule.height,
      fill: shape.rule.colour,
    },
    dimmedPart([
      setText(tokens, {
        id: 'rank',
        text: "{item.rank == null ? '—' : pad(item.rank, 2)}",
        x: shape.rank.x,
        y: row.height / 2,
        align: 'center',
        size: shape.rank.size,
        weight: tokens.numberWeight,
        colour: mute,
        maxWidth: shape.rank.maxWidth,
        shrink: 'both',
      }),
      endingPair('name-line', [
        setText(tokens, {
          id: 'name',
          text: NAME_TEXT,
          x: shape.nameX,
          y: upper,
          font: 'theme.body',
          size: shape.nameSize,
          weight: shape.nameWeight,
          colour: name,
          ...nameBeforePp(shape.nameX, shape.nameFree),
        }),
        {
          type: 'group',
          id: 'pp-line',
          x: right(shape.ppRight),
          y: upper,
          width: 0,
          height: 0,
          children: [
            setText(tokens, {
              id: 'pp-unit',
              text: 'pp',
              x: 0,
              y: shape.ppUnitDrop,
              align: 'right',
              size: shape.ppUnitSize,
              weight: tokens.numberWeight,
              colour: name,
            }),
            setText(tokens, {
              id: 'pp',
              // The play's row writes the gliding pp of the pp element.
              text: `{item.pp == null ? '—' : thousands(${GLIDING_PP})}`,
              x: -shape.ppUnitGap,
              y: 0,
              align: 'right',
              size: shape.ppSize,
              weight: tokens.numberWeight,
              colour: name,
              tabular: true,
              maxWidth: shape.ppRoom,
              shrink: 'both',
            }),
          ],
        },
      ]),
      {
        type: 'group',
        id: 'details',
        x: shape.nameX,
        width: `var(--contentWidth) - ${shape.nameX} - ${shape.detailsFree}`,
        layout: { direction: 'row', gap: shape.detailsGap, align: 'start' },
        children: [
          small({
            id: 'score',
            text: TOTAL_SCORE,
            colour: mute,
            maxWidth: shape.detailsRoom.score,
            shrink: 'both',
          }),
          small({
            id: 'combo',
            text: "{thousands(item.combo.max) + 'x'}",
            colour: mute,
            maxWidth: shape.detailsRoom.combo,
            shrink: 'both',
          }),
          small({
            id: 'misses',
            text: '{item.count.miss}×',
            visible: 'item.count.miss > 0',
            colour: 'theme.judgement.miss',
            maxWidth: shape.detailsRoom.misses,
            shrink: 'both',
          }),
        ],
      },
      small({
        id: 'accuracy',
        text: '{item.accuracy.text}%',
        x: right(shape.ppRight),
        align: 'right',
        colour: mute,
        maxWidth: shape.accuracyRoom,
        shrink: 'both',
      }),
      modIconsGroup({
        x: right(shape.modsColumn),
        y: 0,
        column: shape.modsColumn,
        height: row.height,
        visible: `item.hasModIcons and ${ONE_LINE_OF_MODS}`,
        max: MODS_ON_ONE_LINE,
        badge: modBadge,
      }),
      setText(tokens, {
        id: 'mods',
        visible: `item.mods != '' and item.hasModIcons != true and ${ONE_LINE_OF_MODS}`,
        text: '{item.mods}',
        x: 'var(--contentWidth)',
        y: row.height / 2,
        align: 'right',
        size: mods.size,
        weight: tokens.numberWeight,
        colour: mute,
        maxWidth: mods.room,
        shrink: 'x',
        minShrink: mods.least,
        overflow: 'ellipsis',
      }),
      ...modLines({
        x: right(shape.modsColumn),
        width: shape.modsColumn,
        inner: mods.room,
        align: 'right',
        lines: 4,
        middle: 23,
        size: mods.size,
        text: (spec) => setText(tokens, { ...spec, weight: tokens.numberWeight, colour: mute }),
        iconsHeight: 41,
        badge: modBadge,
        speedInk: mute,
      }),
    ]),
  ]);
}

/** The live leaderboard as rows on thin rules, the play being shown in brackets. */
export function leaderboardBrackets(
  tokens: SetTokens,
  shape: LeaderboardBracket,
): StylePackManifest {
  const { row } = tokens.leaderboard;
  return setManifest(tokens, 'leaderboard', {
    follow: FOLLOW_DECLARATION,
    description:
      'Rows on thin rules with no plate: the rank, the name with the score under it, the pp, the mods; the play being shown stands in brackets.',
    ...boxAndPlace('leaderboard'),
    params: boardParams(false, tokens.leaderboard.otherRows),
    vars: { ...boardVars(tokens), contentWidth: CONTENT_WIDTH(tokens) },
    root: setBoardRoot([
      ...boardRows([content(tokens, shape)], {
        left: 0,
        height: row.height,
        // The break stands in the column of the ranks.
        x: row.left + shape.rank.x,
        colour: 'theme.muted',
      }),
      {
        ...setLabel(tokens, {
          id: 'footer',
          visible: 'var(--footer) and leaderboard.order != null',
          text: 'Sorted by {leaderboard.order}',
          x: `${FIT_WIDTH} / 2`,
          y: `var(--listRows) * var(--rowHeight) + ${shape.footerY}`,
          align: 'center',
          size: shape.footerSize,
        }),
      },
    ]),
  });
}
