import type { StyleNode, StylePackManifest } from '../../types.ts';
import { BOARD_VARS, ORDER_PARAM, boardRoot, rowsParam } from '../leaderboard-shared.ts';
import { PLACEHOLDER_TONES, standInPicture } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { PP_GLIDE, platePalette, setLabel, setManifest, setText } from './tokens.ts';
import type { LeaderboardBlocks, LeaderboardPlain, SetTokens } from './token-types.ts';

/** The rows of a leaderboard that have a profile picture: plain, or on blocks. */
type Rows = LeaderboardPlain | LeaderboardBlocks;

/** A text of a row, vertically centred on `y` (an expression of the row's variables). */
function cell(
  tokens: SetTokens,
  shape: Rows,
  spec: Omit<Parameters<typeof setText>[1], 'shadow' | 'weight'> & {
    readonly weight?: number;
    readonly muted?: boolean;
  },
): StyleNode {
  const { muted, weight, ...rest } = spec;
  return setText(tokens, {
    ...rest,
    weight: weight ?? 600,
    ...(muted === true && shape.kind === 'plain'
      ? { opacity: `item.live ? 1 : ${shape.dimmed}` }
      : {}),
  });
}

/** The row's picture: a stand-in on a tone of the name, its initial, and the profile picture. */
function pictureNodes(tokens: SetTokens, shape: Rows): StyleNode {
  const { row } = tokens.leaderboard;
  const { avatar } = shape;
  const side = avatar.side;
  return {
    type: 'group',
    id: 'picture',
    visible: 'var(--avatars)',
    x: avatar.x,
    y: (row.height - side) / 2,
    width: side,
    height: side,
    children: standInPicture({
      avatar: 'item.avatar',
      side,
      radius: avatar.radius,
      fill: `pick(mod(hash(item.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`,
      initial: setText(tokens, {
        id: 'initial',
        visible: 'item.avatar == null',
        text: "{initial(item.name) ?? '?'}",
        x: side / 2,
        y: side / 2,
        align: 'center',
        size: 17,
        weight: 800,
        colour: platePalette(tokens).smallInk,
      }),
    }),
  };
}

/** One row's content at full size, in a group the row shrinks when many rows are shown. */
function content(tokens: SetTokens, shape: Rows): StyleNode {
  const { row, upper, lower } = tokens.leaderboard;
  const { fromRight, mods, rank } = shape;
  const right = (from: number): string => `var(--contentWidth) - ${from}`;
  // On blocks the play's row turns them over: its ink goes dark where the others' is light.
  const text =
    shape.kind === 'plain'
      ? 'theme.text'
      : `item.live ? ${platePalette(tokens).onLight} : theme.text`;
  const muted =
    shape.kind === 'plain' ? 'theme.muted' : `item.live ? ${shape.liveMuted} : theme.muted`;
  const plates: StyleNode[] =
    shape.kind === 'plain'
      ? []
      : [
          {
            type: 'rect',
            id: 'rank-block',
            y: (row.height - shape.height) / 2,
            width: shape.rankCell,
            height: shape.height,
            fill: `item.live ? theme.accent : ${platePalette(tokens).raised}`,
          },
          {
            type: 'rect',
            id: 'body-block',
            x: shape.rankCell,
            y: (row.height - shape.height) / 2,
            width: `var(--contentWidth) - ${shape.rankCell}`,
            height: shape.height,
            fill: 'item.live ? theme.text : theme.surface',
          },
        ];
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
      ...plates,
      cell(tokens, shape, {
        id: 'rank',
        text: '{item.rank}',
        x: rank.x,
        y: 'var(--rankY)',
        align: 'center',
        size: rank.size,
        weight: 800,
        colour: shape.kind === 'plain' ? 'theme.muted' : text,
      }),
      pictureNodes(tokens, shape),
      cell(tokens, shape, {
        id: 'grade',
        text: '{item.grade}',
        x: 'var(--gradeX)',
        y: 'var(--gradeY)',
        align: 'center',
        size: 14,
        weight: 900,
        colour: '#ffffff',
        tint: 'item.grade.colour',
      }),
      cell(tokens, shape, {
        id: 'name',
        text: '{ellipsis(item.name, 14)}',
        x: 'var(--nameX)',
        y: upper,
        size: 17,
        weight: 700,
        colour: text,
        ...(tokens.capitals ? { uppercase: true } : {}),
        muted: true,
      }),
      cell(tokens, shape, {
        id: 'score',
        text: "{fixed(item.score / 1000000, 1) + 'M'}",
        x: 'var(--nameX)',
        y: lower,
        size: 14,
        colour: muted,
        tabular: true,
      }),
      cell(tokens, shape, {
        id: 'combo',
        text: "{thousands(item.combo.max) + 'x'}",
        x: right(fromRight.combo),
        y: lower,
        align: 'right',
        size: 14,
        colour: muted,
        tabular: true,
      }),
      cell(tokens, shape, {
        id: 'misses',
        visible: 'item.count.miss > 0',
        text: '{item.count.miss}',
        x: right(fromRight.miss),
        y: lower,
        align: 'right',
        size: 14,
        weight: 700,
        colour: 'theme.judgement.miss',
        tabular: true,
      }),
      cell(tokens, shape, {
        id: 'pp',
        // The play's row writes the gliding pp of the pp element, so that the two always show the
        // same number. The rows are still ranked by the pp itself (the order comes with the list):
        // for a moment after a rise the row can be above a rival whose number is higher than its
        // own, which reads as a motion catching up with an event, not as a mistake.
        text: "{item.pp == null ? '—' : thousands(item.live ? (var(--glide) ?? item.pp) : item.pp)}pp",
        x: right(fromRight.pp),
        y: upper,
        align: 'right',
        size: 18,
        weight: 800,
        colour: text,
        tabular: true,
        muted: true,
      }),
      cell(tokens, shape, {
        id: 'accuracy',
        text: '{item.accuracy.text}%',
        x: right(fromRight.pp),
        y: lower,
        align: 'right',
        size: 14,
        colour: muted,
        tabular: true,
      }),
      {
        type: 'group',
        id: 'mods',
        visible: "item.mods != ''",
        x: right(fromRight.mods),
        y: (row.height - mods.height) / 2,
        width: mods.width,
        height: mods.height,
        children: [
          { type: 'rect', id: 'mods-plate', ...mods, fill: platePalette(tokens).raised },
          setText(tokens, {
            id: 'mods-text',
            text: '{slice(item.mods, 0, 4)}',
            x: mods.width / 2,
            y: mods.height / 2 + 0.5,
            align: 'center',
            size: 10,
            weight: 800,
            colour: tokens.palette.neutral,
          }),
        ],
      },
    ],
  };
}

/**
 * The live leaderboard as plain rows with no plate: the rank, a square picture with the grade at
 * its corner, the name with the score and combo under it, the pp and accuracy, the mods. The
 * play being shown has a bar at its left and the full colour; the others are dimmed. Rows glide
 * when a rank changes, and the footer says how the board is sorted.
 */
export function leaderboardSet(tokens: SetTokens): StylePackManifest {
  const { row, footer, shape } = tokens.leaderboard;
  const { nameX, rank, grade, footerItalic } = shape;
  return setManifest(tokens, 'leaderboard', {
    description: 'Plain rows with a profile picture, the grade, the pp and the accuracy.',
    ...boxAndPlace('leaderboard'),
    params: [
      rowsParam(8, 12),
      ORDER_PARAM,
      { key: 'avatars', kind: 'boolean', label: 'Profile pictures', default: true },
      { key: 'footer', kind: 'boolean', label: 'Sort order footer', default: true },
    ],
    vars: {
      shown: BOARD_VARS.shown,
      glide: PP_GLIDE,
      footerHeight: `var(--footer) ? ${footer} : 0`,
      // A row is as high as it is at full size, or less when the rows would not fit the box.
      rowHeight: `min(${row.height}, (box.height - var(--footerHeight)) / var(--rows))`,
      shrink: `min(1, var(--rowHeight) / ${row.height})`,
      contentWidth: `${row.width} / var(--shrink)`,
      contentTop: `(var(--rowHeight) - ${row.height} * var(--shrink)) / 2`,
      nameX: `var(--avatars) ? ${nameX.withAvatar} : ${nameX.without}`,
      // Without pictures the grade sits under the rank instead of on the picture.
      rankY: `var(--avatars) ? ${rank.withAvatarY} : ${rank.withoutY}`,
      gradeX: `var(--avatars) ? ${grade.withAvatar.x} : ${grade.without.x}`,
      gradeY: `var(--avatars) ? ${grade.withAvatar.y} : ${grade.without.y}`,
    },
    root: boardRoot([
      {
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
          children: [
            ...(shape.kind === 'plain'
              ? [
                  {
                    type: 'rect',
                    id: 'mark',
                    visible: 'item.live',
                    y: `(var(--rowHeight) - ${shape.markHeight} * var(--shrink)) / 2`,
                    width: shape.mark,
                    height: `${shape.markHeight} * var(--shrink)`,
                    fill: 'theme.accent',
                  } satisfies StyleNode,
                ]
              : []),
            content(tokens, shape),
          ],
        },
      },
      ...(shape.kind === 'plain'
        ? []
        : [
            {
              type: 'rect',
              id: 'footer-block',
              visible: 'var(--footer) and leaderboard.order != null',
              y: 'length(var(--shown)) * var(--rowHeight)',
              width: 'box.width',
              height: footer,
              fill: 'theme.surface',
            } satisfies StyleNode,
          ]),
      setLabel(tokens, {
        id: 'footer',
        visible: 'var(--footer) and leaderboard.order != null',
        text: 'Sorted by {leaderboard.order}',
        x: 'box.width / 2',
        y: `length(var(--shown)) * var(--rowHeight) + ${footer / 2}`,
        align: 'center',
        size: 14,
        italic: footerItalic,
      }),
    ]),
  });
}
