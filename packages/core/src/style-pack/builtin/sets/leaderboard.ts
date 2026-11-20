import type { StyleNode, StylePackManifest } from '../../types.ts';
import { BOARD_VARS, ORDER_PARAM, boardRoot, rowsParam } from '../leaderboard-shared.ts';
import { PLACEHOLDER_TONES } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/**
 * A row as drawn at full size: its height, the width of its content (which starts 12 px in, the
 * live row's marker being to its left), and the columns' places. Right-hand columns are counted
 * from the content's right edge, so that a row that is shrunk to fit many rows still fills the
 * width.
 */
const ROW = { height: 47, width: 332, left: 12, mark: 4 } as const;
const FOOTER = 24;
const AVATAR = { x: 24, side: 36, radius: 3 } as const;
const NAME_X_WITH_AVATAR = 72;
const NAME_X = 24;
/** The middle lines of a row's two text lines. */
const UPPER = 13;
const LOWER = 32.5;
/** How far the right-hand columns' right edges are from the content's right edge. */
const FROM_RIGHT = { pp: 36, miss: 126, combo: 144, mods: 32 } as const;
const MODS_BOX = { width: 32, height: 18 } as const;
/** The muted rows (everyone but the play being shown) are drawn this strong. */
const DIMMED = 0.82;

/** A text of a row, vertically centred on `y` (an expression of the row's variables). */
function cell(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'shadow' | 'weight'> & {
    readonly weight?: number;
    readonly muted?: boolean;
  },
): StyleNode {
  const { muted, weight, ...rest } = spec;
  return setText(tokens, {
    ...rest,
    weight: weight ?? 600,
    ...(muted === true ? { opacity: `item.live ? 1 : ${DIMMED}` } : {}),
  });
}

/** The row's picture: a stand-in on a tone of the name, its initial, and the profile picture. */
function pictureNodes(tokens: SetTokens): StyleNode {
  const side = AVATAR.side;
  return {
    type: 'group',
    id: 'picture',
    visible: 'var(--avatars)',
    x: AVATAR.x,
    y: (ROW.height - side) / 2,
    width: side,
    height: side,
    children: [
      {
        type: 'rect',
        id: 'stand-in',
        visible: 'item.avatar == null',
        width: side,
        height: side,
        radius: AVATAR.radius,
        fill: `pick(mod(hash(item.name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`,
      },
      setText(tokens, {
        id: 'initial',
        visible: 'item.avatar == null',
        text: "{initial(item.name) ?? '?'}",
        x: side / 2,
        y: side / 2,
        align: 'center',
        size: 17,
        weight: 800,
        colour: '#dddddd',
      }),
      {
        type: 'image',
        id: 'avatar',
        src: 'item.avatar',
        fit: 'cover',
        width: side,
        height: side,
        radius: AVATAR.radius,
      },
    ],
  };
}

/** One row's content at full size, in a group the row shrinks when many rows are shown. */
function content(tokens: SetTokens): StyleNode {
  const right = (from: number): string => `var(--contentWidth) - ${from}`;
  return {
    type: 'group',
    id: 'content',
    x: ROW.left,
    y: 'var(--contentTop)',
    width: 'var(--contentWidth)',
    height: ROW.height,
    scale: 'var(--shrink)',
    origin: [0, 0],
    children: [
      cell(tokens, {
        id: 'rank',
        text: '{item.rank}',
        x: 9,
        y: 'var(--rankY)',
        align: 'center',
        size: 16,
        weight: 800,
        colour: 'theme.muted',
      }),
      pictureNodes(tokens),
      cell(tokens, {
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
      cell(tokens, {
        id: 'name',
        text: '{ellipsis(item.name, 14)}',
        x: 'var(--nameX)',
        y: UPPER,
        size: 17,
        weight: 700,
        muted: true,
      }),
      cell(tokens, {
        id: 'score',
        text: "{fixed(item.score / 1000000, 1) + 'M'}",
        x: 'var(--nameX)',
        y: LOWER,
        size: 14,
        colour: 'theme.muted',
        tabular: true,
      }),
      cell(tokens, {
        id: 'combo',
        text: "{thousands(item.combo.max) + 'x'}",
        x: right(FROM_RIGHT.combo),
        y: LOWER,
        align: 'right',
        size: 14,
        colour: 'theme.muted',
        tabular: true,
      }),
      cell(tokens, {
        id: 'misses',
        visible: 'item.count.miss > 0',
        text: '{item.count.miss}',
        x: right(FROM_RIGHT.miss),
        y: LOWER,
        align: 'right',
        size: 14,
        weight: 700,
        colour: 'theme.judgement.miss',
        tabular: true,
      }),
      cell(tokens, {
        id: 'pp',
        text: "{item.pp == null ? '—' : thousands(item.pp)}pp",
        x: right(FROM_RIGHT.pp),
        y: UPPER,
        align: 'right',
        size: 18,
        weight: 800,
        tabular: true,
        muted: true,
      }),
      cell(tokens, {
        id: 'accuracy',
        text: '{item.accuracy.text}%',
        x: right(FROM_RIGHT.pp),
        y: LOWER,
        align: 'right',
        size: 14,
        colour: 'theme.muted',
        tabular: true,
      }),
      {
        type: 'group',
        id: 'mods',
        visible: "item.mods != ''",
        x: right(FROM_RIGHT.mods),
        y: (ROW.height - MODS_BOX.height) / 2,
        width: MODS_BOX.width,
        height: MODS_BOX.height,
        children: [
          { type: 'rect', id: 'mods-plate', ...MODS_BOX, fill: '#2a2d31' },
          setText(tokens, {
            id: 'mods-text',
            text: '{slice(item.mods, 0, 4)}',
            x: MODS_BOX.width / 2,
            y: MODS_BOX.height / 2 + 0.5,
            align: 'center',
            size: 10,
            weight: 800,
            colour: '#c9ced4',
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
      footerHeight: `var(--footer) ? ${FOOTER} : 0`,
      // A row is as high as it is at full size, or less when the rows would not fit the box.
      rowHeight: `min(${ROW.height}, (box.height - var(--footerHeight)) / var(--rows))`,
      shrink: `min(1, var(--rowHeight) / ${ROW.height})`,
      contentWidth: `${ROW.width} / var(--shrink)`,
      contentTop: '(var(--rowHeight) - 47 * var(--shrink)) / 2',
      nameX: `var(--avatars) ? ${NAME_X_WITH_AVATAR} : ${NAME_X}`,
      // Without pictures the grade sits under the rank instead of on the picture.
      rankY: 'var(--avatars) ? 23.5 : 15',
      gradeX: 'var(--avatars) ? 56 : 9',
      gradeY: 'var(--avatars) ? 34 : 33',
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
            {
              type: 'rect',
              id: 'mark',
              visible: 'item.live',
              y: '(var(--rowHeight) - 34 * var(--shrink)) / 2',
              width: ROW.mark,
              height: '34 * var(--shrink)',
              fill: 'theme.accent',
            },
            content(tokens),
          ],
        },
      },
      setLabel(tokens, {
        id: 'footer',
        visible: 'var(--footer) and leaderboard.order != null',
        text: 'Sorted by {leaderboard.order}',
        x: 'box.width / 2',
        y: `length(var(--shown)) * var(--rowHeight) + ${FOOTER / 2}`,
        align: 'center',
        size: 14,
        italic: true,
      }),
    ]),
  });
}
