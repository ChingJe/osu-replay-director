import type { StyleNode, StylePackManifest } from '../../types.ts';
import { MODS_TEXT_FLOOR, NAME_TEXT, nameFit, rankRoom } from '../leaderboard-shared.ts';
import { FIT_WIDTH } from './fit.ts';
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
import { modIconsGroup } from './mod-icons.ts';
import { plateInk, setManifest, setText, slantedPlate } from './tokens.ts';
import type { LeaderboardSlabs } from './leaderboard-tokens.ts';
import type { SetTokens } from './token-types.ts';

/**
 * The ink of a row's main text and of its secondary text, and the ink of the writing on the
 * mods' plate: on the play's row, which is in the accent, it follows the accent's luminance so a
 * dark accent keeps its writing readable.
 */
function rowInk(shape: LeaderboardSlabs): {
  readonly ink: string;
  readonly muted: string;
  readonly onAccent: string;
  readonly onMods: string;
} {
  const onAccent = plateInk('theme.accent', shape.ink);
  return {
    ink: `item.live ? ${onAccent} : theme.text`,
    muted: `item.live ? ${plateInk('theme.accent', shape.ink, 'muted')} : theme.muted`,
    onAccent,
    onMods: plateInk('theme.text', shape.ink),
  };
}

/** One row's content at full size, in a group the row shrinks when many rows are shown. */
function content(tokens: SetTokens, shape: LeaderboardSlabs): StyleNode {
  const { row, upper, lower } = tokens.leaderboard;
  const { ink, muted, onAccent, onMods } = rowInk(shape);
  const right = (from: number): string => `var(--contentWidth) - ${from}`;
  const { rank, mods, fromRight } = shape;
  const slabTop = (row.height - shape.height) / 2;
  // The room the score ("123.4M") takes at the left of the score line, before the combo.
  const scoreRoom = 3.6 * shape.lineSize;
  // The text of a row has no shadow: it stands on a plate.
  const text = (spec: Omit<Parameters<typeof setText>[1], 'shadow'>): StyleNode =>
    setText(tokens, { ...spec, shadow: false });
  const small = (
    spec: Omit<Parameters<typeof setText>[1], 'size' | 'weight'> & { weight?: number },
  ): StyleNode => text({ size: shape.lineSize, weight: 800, tabular: true, ...spec });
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
      {
        ...slantedPlate(tokens, {
          id: 'slab',
          side: 'left',
          width: 'var(--contentWidth)',
          height: shape.height,
          fill: 'item.live ? theme.accent : theme.surface',
          lean: shape.lean,
        }),
        y: slabTop,
      },
      dimmedPart([
        {
          type: 'group',
          id: 'rank-circle',
          x: rank.x - rank.side / 2,
          y: (row.height - rank.side) / 2,
          width: rank.side,
          height: rank.side,
          children: [
            {
              type: 'ellipse',
              id: 'rank-ring',
              // The ring is drawn inside its box, so the box is the circle's outer edge.
              x: 0,
              y: 0,
              width: rank.side,
              height: rank.side,
              fill: rank.fill,
              stroke: { width: rank.ring, colour: `item.live ? ${onAccent} : theme.text` },
            },
            text({
              id: 'rank',
              text: '{item.rank.text}',
              x: rank.side / 2,
              y: rank.side / 2,
              align: 'center',
              size: rank.size,
              weight: 900,
              colour: 'theme.text',
              maxWidth: rankRoom(rank.maxWidth, rank.tightWidth),
            }),
          ],
        },
        text({
          id: 'name',
          text: NAME_TEXT,
          x: shape.nameX,
          y: upper,
          size: shape.nameSize,
          weight: 900,
          colour: ink,
          // The name ends before the pp, which is at most four digits wide; a longer one is
          // shrunk to fit.
          ...nameFit(
            `var(--contentWidth) - ${fromRight.pp} - ${ppRoom(shape.ppSize, true)} - ${shape.nameX} - 8`,
          ),
        }),
        small({
          id: 'score',
          text: TOTAL_SCORE,
          x: shape.nameX,
          y: lower,
          colour: muted,
          maxWidth: scoreRoom,
          shrink: 'both',
        }),
        small({
          id: 'combo',
          text: "{thousands(item.combo.max) + 'x'}",
          x: right(fromRight.combo),
          y: lower,
          align: 'right',
          colour: muted,
          // The combo has what lies between the score and the misses; a longer one is squeezed.
          maxWidth: `var(--contentWidth) - ${fromRight.combo} - ${shape.nameX} - ${scoreRoom}`,
        }),
        small({
          id: 'misses',
          visible: 'item.count.miss > 0',
          text: '{item.count.miss}',
          x: right(fromRight.miss),
          y: lower,
          align: 'right',
          weight: 900,
          colour: shape.missColour,
          // The misses end where the combo's room begins: three digits fit, more are squeezed.
          maxWidth: fromRight.combo - fromRight.miss - 8,
        }),
        // The grade stands between the ring and the name, on the row's middle line, clear of both.
        text({
          id: 'grade',
          text: '{item.grade}',
          x: shape.grade.x,
          y: row.height / 2,
          align: 'center',
          size: shape.grade.size,
          maxWidth: shape.grade.maxWidth,
          shrink: 'both',
          minShrink: 0.4,
          weight: 900,
          colour: `item.live ? ${onAccent} : item.grade.colour`,
        }),
        text({
          id: 'pp',
          // The play's row writes the gliding pp of the pp element.
          text: `{item.pp == null ? '—' : thousands(${GLIDING_PP})}pp`,
          x: right(fromRight.pp),
          y: upper,
          align: 'right',
          size: shape.ppSize,
          weight: 900,
          colour: ink,
          tabular: true,
        }),
        small({
          id: 'accuracy',
          text: '{item.accuracy.text}%',
          x: right(fromRight.pp),
          y: lower,
          align: 'right',
          colour: muted,
          // The accuracy ends before the mods' plate, which stands to its left on this line.
          maxWidth: fromRight.mods - mods.width - fromRight.pp - 4,
          shrink: 'both',
        }),
        modIconsGroup({
          x: right(fromRight.mods),
          y: lower - mods.height / 2,
          column: mods.width,
          height: mods.height,
          badge: {
            fill: 'theme.text',
            text: (spec) =>
              text({
                ...spec,
                align: 'center',
                size: mods.size,
                weight: 900,
                colour: onMods,
                shrink: 'both',
              }),
          },
        }),
        {
          type: 'group',
          id: 'mods',
          visible: "item.mods != '' and item.hasModIcons != true",
          x: right(fromRight.mods),
          y: lower - mods.height / 2,
          width: mods.width,
          height: mods.height,
          children: [
            slantedPlate(tokens, {
              id: 'mods-plate',
              side: 'left',
              width: mods.width,
              height: mods.height,
              fill: 'theme.text',
              lean: mods.lean,
            }),
            text({
              id: 'mods-text',
              // A long combination is shrunk evenly to the plate, then cut with an ellipsis.
              text: '{item.mods}',
              x: mods.width / 2,
              y: mods.height / 2 + 0.5,
              align: 'center',
              size: mods.size,
              weight: 900,
              colour: onMods,
              maxWidth: mods.width - 2 * mods.lean,
              shrink: 'x',
              minShrink: MODS_TEXT_FLOOR,
              overflow: 'ellipsis',
            }),
          ],
        },
      ]),
    ],
  };
}

/**
 * The live leaderboard as slabs: each row a dark plate with the rank in a ring, the name with the
 * score and combo under it, the grade and the misses, the pp with the accuracy under it and the
 * mods on a small slanted plate. The play being shown is a plate in the accent. Rows glide when
 * a rank changes, and the footer says how the board is sorted.
 */
export function leaderboardSlabs(tokens: SetTokens, shape: LeaderboardSlabs): StylePackManifest {
  const { footer, row } = tokens.leaderboard;
  return setManifest(tokens, 'leaderboard', {
    follow: FOLLOW_DECLARATION,
    description:
      'Rows on dark plates with the rank in a ring, the name, the pp, the accuracy and the mods.',
    ...boxAndPlace('leaderboard'),
    params: boardParams(false, tokens.leaderboard.otherRows),
    vars: boardVars(tokens),
    root: setBoardRoot([
      ...boardRows([content(tokens, shape)], {
        left: row.left,
        height: row.height,
        x: shape.rank.x,
        colour: 'theme.muted',
      }),
      setText(tokens, {
        id: 'footer',
        visible: 'var(--footer) and leaderboard.order != null',
        text: 'Sorted by {leaderboard.order}',
        x: `${FIT_WIDTH} / 2`,
        y: `var(--listRows) * var(--rowHeight) + ${footer / 2}`,
        align: 'center',
        size: shape.footer.size,
        weight: 900,
        font: 'theme.body',
        colour: 'theme.muted',
        uppercase: true,
        letterSpacing: shape.footer.size * shape.footer.spacing,
      }),
    ]),
  });
}
