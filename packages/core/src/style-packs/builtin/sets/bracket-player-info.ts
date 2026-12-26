/** The ranks beside the player's picture in a bracket set: the country rank to its left, the global rank to its right. */

import type { StyleNode } from '../../types.ts';
import { CODE_ON, flagAt, playerFlag, roomBeside } from './flag-player-info.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { PlayerBracket } from './player-token-types.ts';

/** The ring and the arc of the mark before the global rank, in a square 16 px wide. */
function globe(shape: PlayerBracket): StyleNode {
  const drop = shape.rankY - 8;
  return {
    type: 'group',
    id: 'globe',
    width: 16,
    height: 124,
    children: [
      {
        type: 'ellipse',
        id: 'globe-ring',
        x: 1.5,
        y: 1.5 + drop,
        width: 13,
        height: 13,
        stroke: { width: 2, colour: 'theme.text', align: 'center' },
      },
      {
        type: 'ellipse',
        id: 'globe-arc',
        x: 5.4,
        y: 1.5 + drop,
        width: 5.2,
        height: 13,
        stroke: { width: 1.5, colour: 'theme.text', align: 'center' },
      },
    ],
  };
}

/** A rank, `rankSize` px high on the rank line. */
function rank(
  tokens: SetTokens,
  shape: PlayerBracket,
  spec: {
    readonly id: string;
    readonly text: string;
    readonly align?: 'right';
    readonly maxWidth: number | string;
  },
): StyleNode {
  return setText(tokens, {
    ...spec,
    y: shape.rankY,
    size: shape.rankSize,
    weight: tokens.numberWeight,
    shrink: 'both',
  });
}

/** The two ranks: the code of the country in the accent before its rank, a globe before the global one. */
export function bracketRanks(tokens: SetTokens, shape: PlayerBracket): StyleNode[] {
  const flag = playerFlag(tokens);
  return [
    {
      type: 'group',
      id: 'country-rank',
      visible: 'var(--ranks) and player.countryRank != null',
      children: [
        {
          type: 'group',
          id: 'country-line',
          x: 0,
          y: 0,
          width: shape.leftWidth,
          height: 124,
          layout: { direction: 'row', gap: 6, align: 'end' },
          children: [
            setLabel(tokens, {
              id: 'country-code',
              text: '{player.country}',
              y: shape.rankY,
              size: shape.codeSize,
              colour: 'theme.accent',
              visible: CODE_ON,
            }),
            flagAt(flag, shape.rankY),
            rank(tokens, shape, {
              id: 'country-rank-number',
              text: "{'#' + thousands(player.countryRank)}",
              align: 'right',
              maxWidth: roomBeside(flag, shape.leftWidth - 6, 110),
            }),
          ],
        },
      ],
    },
    {
      type: 'group',
      id: 'global-rank',
      visible: 'var(--ranks) and player.globalRank != null',
      children: [
        {
          type: 'group',
          id: 'global-line',
          x: shape.rightX,
          y: 0,
          width: shape.rightWidth,
          height: 124,
          layout: { direction: 'row', gap: 6, align: 'start' },
          children: [
            globe(shape),
            rank(tokens, shape, {
              id: 'global-rank-number',
              text: "{'#' + thousands(player.globalRank)}",
              maxWidth: 122,
            }),
          ],
        },
      ],
    },
  ];
}
