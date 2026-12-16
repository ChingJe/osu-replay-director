/** The leaderboard as rows of paper: the play's row in the accent with the second ink beside it. */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { FOLLOW_DECLARATION } from '../leaderboard-follow.ts';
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
} from './leaderboard-board.ts';
import { modIconsGroup } from './mod-icons.ts';
import { paperLabel, paperNumber, paperPalette } from './paper.ts';
import { inkRect, rect } from '../paper-draw.ts';
import { CLEAR } from '../shared.ts';
import { FIT_WIDTH } from './fit.ts';
import { setManifest } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { LeaderboardPaper } from './paper-token-types.ts';

/** A text of a row in the body face. */
function body(tokens: SetTokens, spec: Omit<Parameters<typeof paperNumber>[1], 'font'>): StyleNode {
  return paperNumber(tokens, { ...spec, font: 'theme.body' });
}

/** The row's picture: a stand-in in the second ink with the initial in paper, and the picture. */
function picture(tokens: SetTokens, shape: LeaderboardPaper): StyleNode {
  const { avatar } = shape;
  const { secondInk } = paperPalette(tokens);
  return {
    type: 'group',
    id: 'picture',
    visible: 'var(--avatars)',
    x: avatar.x,
    y: avatar.y,
    width: avatar.side,
    height: avatar.side,
    children: [
      rect('stand-in', {
        visible: 'item.avatar == null',
        width: avatar.side,
        height: avatar.side,
        fill: secondInk,
      }),
      paperNumber(tokens, {
        id: 'initial',
        text: "{initial(item.name) ?? '?'}",
        visible: 'item.avatar == null',
        x: avatar.side / 2,
        y: avatar.initialY,
        align: 'center',
        font: 'theme.display',
        size: avatar.initialSize,
        colour: 'theme.surface',
      }),
      {
        type: 'image',
        id: 'avatar',
        src: 'item.avatar',
        fit: 'cover',
        width: avatar.side,
        height: avatar.side,
      },
    ],
  };
}

/** One row's content at full size. */
function content(tokens: SetTokens, shape: LeaderboardPaper): StyleNode {
  const { row } = tokens.leaderboard;
  const { plate, rank, name, pp, details, mods } = shape;
  const { secondInk } = paperPalette(tokens);
  const right = (from: number): string => `var(--contentWidth) - ${from}`;
  const ink = 'item.live ? theme.text : ';
  const detailsRoom = `var(--contentWidth) - ${details.right} - var(--nameX)`;
  const modsY = mods.y;
  const outline = { width: 1.5, colour: 'theme.text' };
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
          type: 'group',
          id: 'plate-live',
          visible: 'item.live',
          children: [
            inkRect(
              'plate-ink',
              {
                y: plate.y,
                width: `var(--contentWidth) - ${plate.off}`,
                height: plate.height - plate.off,
              },
              secondInk,
              plate.off,
            ),
            rect('plate-live-paper', {
              y: plate.y,
              width: `var(--contentWidth) - ${plate.off}`,
              height: plate.height - plate.off,
              fill: 'theme.accent',
            }),
          ],
        },
        rect('plate-flat', {
          visible: 'not item.live',
          y: plate.y,
          width: 'var(--contentWidth)',
          height: plate.height,
          fill: shape.flat,
        }),
        paperNumber(tokens, {
          id: 'rank',
          text: '{item.rank.text}',
          x: rank.x,
          y: rank.y,
          align: 'center',
          font: 'theme.display',
          size: rank.size,
          colour: `${ink}${secondInk}`,
          maxWidth: rankRoom(rank.maxWidth, rank.tightWidth),
          shrink: 'both',
        }),
        picture(tokens, shape),
        body(tokens, {
          id: 'name',
          text: NAME_TEXT,
          x: 'var(--nameX)',
          y: name.y,
          size: name.size,
          weight: name.weight,
          ...nameFit(`var(--contentWidth) - ${name.keepRight} - var(--nameX)`),
        }),
        paperNumber(tokens, {
          id: 'pp',
          text: `{item.pp == null ? '—' : thousands(${GLIDING_PP})}pp`,
          x: right(pp.right),
          y: name.y,
          align: 'right',
          size: pp.size,
          tabular: true,
        }),
        {
          type: 'group',
          id: 'details',
          x: 'var(--nameX)',
          y: details.y,
          width: detailsRoom,
          height: 16,
          layout: { direction: 'row', gap: details.gap, align: 'start' },
          children: [
            body(tokens, {
              id: 'score',
              text: TOTAL_SCORE,
              y: 0,
              size: details.size,
              weight: name.weight,
              colour: `${ink}theme.muted`,
              maxWidth: `(${detailsRoom}) * ${details.scoreShare}`,
              shrink: 'both',
            }),
            body(tokens, {
              id: 'dot',
              text: '·',
              y: 0,
              size: details.size,
              weight: name.weight,
              colour: `${ink}theme.muted`,
            }),
            body(tokens, {
              id: 'combo',
              text: "{thousands(item.combo.max) + 'x'}",
              y: 0,
              size: details.size,
              weight: name.weight,
              colour: `${ink}theme.muted`,
              maxWidth: `(${detailsRoom}) * ${details.comboShare}`,
              shrink: 'both',
            }),
            {
              ...body(tokens, {
                id: 'misses',
                text: '{item.count.miss}×',
                visible: 'item.count.miss > 0',
                y: 0,
                size: details.size,
                weight: name.weight,
              }),
              plate: { fill: 'theme.judgement.miss', padding: [3, 1] },
            },
          ],
        },
        body(tokens, {
          id: 'accuracy',
          text: '{item.accuracy.text}%',
          x: right(pp.right),
          y: details.y,
          align: 'right',
          size: details.size,
          weight: name.weight,
          colour: `${ink}theme.muted`,
          tabular: true,
        }),
        {
          ...modIconsGroup({
            x: right(mods.fromRight),
            y: modsY,
            column: mods.width,
            height: mods.height,
            badge: {
              plate: (spec) =>
                rect(spec.id, {
                  width: spec.width,
                  height: spec.height,
                  fill: 'alpha(theme.surface, 0)',
                  stroke: outline,
                }),
              text: (spec) =>
                paperNumber(tokens, {
                  ...spec,
                  align: 'center',
                  size: mods.size,
                  shrink: 'both',
                }),
            },
          }),
        },
        {
          type: 'group',
          id: 'mods',
          visible: "item.mods != '' and item.hasModIcons != true",
          x: right(mods.fromRight),
          y: modsY,
          width: mods.width,
          height: mods.height,
          children: [
            rect('mods-plate', {
              width: mods.width,
              height: mods.height,
              fill: 'alpha(theme.surface, 0)',
              stroke: outline,
            }),
            paperNumber(tokens, {
              id: 'mods-text',
              text: '{item.mods}',
              x: mods.width / 2,
              y: mods.height / 2 + 0.5,
              align: 'center',
              size: mods.size,
              maxWidth: mods.width - 6,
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
 * The chip under the list: how the board is sorted, on paper (the label's own plate) with the
 * second ink beside it (a copy of the label that writes nothing, its plate in the second ink).
 */
function footer(tokens: SetTokens, shape: LeaderboardPaper): StyleNode[] {
  const { footerChip: chip } = shape;
  const label = (id: string, extra: Partial<StyleNode>): StyleNode => ({
    ...paperLabel(tokens, chip.size, {
      id,
      visible: 'var(--footer) and leaderboard.order != null',
      text: 'Sorted by {leaderboard.order}',
      x: `${FIT_WIDTH} / 2`,
      y: `var(--listRows) * var(--rowHeight) + ${tokens.leaderboard.footer / 2}`,
      align: 'center',
      colour: 'theme.text',
    }),
    ...extra,
  });
  const plate = { padding: [chip.padX, 0], height: chip.height - chip.off, radius: 0 };
  return [
    label('footer-ink', {
      colour: CLEAR,
      x: `${FIT_WIDTH} / 2 + ${chip.off}`,
      y: `var(--listRows) * var(--rowHeight) + ${tokens.leaderboard.footer / 2 + chip.off}`,
      plate: { ...plate, fill: paperPalette(tokens).secondInk },
    }),
    label('footer', { plate: { ...plate, fill: 'theme.surface' } }),
  ];
}

/** The live leaderboard on paper. */
export function leaderboardPaper(tokens: SetTokens, shape: LeaderboardPaper): StylePackManifest {
  const { row } = tokens.leaderboard;
  return setManifest(tokens, 'leaderboard', {
    follow: FOLLOW_DECLARATION,
    description:
      'Rows of paper with a rank, a picture, the name, the pp and the accuracy; the play’s row in the accent with the second ink beside it.',
    ...boxAndPlace('leaderboard'),
    params: boardParams(true, tokens.leaderboard.otherRows),
    vars: {
      ...boardVars(tokens),
      nameX: `var(--avatars) ? ${shape.nameX.withAvatar} : ${shape.nameX.without}`,
    },
    root: setBoardRoot([
      ...boardRows([content(tokens, shape)], {
        left: row.left,
        height: row.height,
        x: `var(--avatars) ? ${shape.avatar.x + shape.avatar.side / 2} : ${shape.nameX.without}`,
        colour: 'theme.muted',
      }),
      ...footer(tokens, shape),
    ]),
  });
}
