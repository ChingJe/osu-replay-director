/** The player element of a cut set: a cut frame round the picture, the name and the ranks on plates that hug them. */

import { CODE_ON, flagAt, playerFlag, roomBeside } from './flag-player-info.ts';
import { onChip } from '../shared.ts';
import type { StyleNode } from '../../types.ts';
import { CUT_ON_ACCENT, cutChip, cutEdge, cutPlate } from '../cut-draw.ts';
import { setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { PlayerCut } from './player-token-types.ts';

/** The frame round the picture of side `side`, and the accent in its cut corner. */
export function cutAvatarFrame(shape: PlayerCut, side: number): StyleNode[] {
  const { pad, cut } = shape.frame;
  const at = { x: -pad, y: -pad };
  return [
    cutPlate('frame', {
      ...at,
      width: side + 2 * pad,
      height: side + 2 * pad,
      cut,
      fill: 'theme.surface',
      line: null,
    }),
    cutEdge('frame-edge', { ...at, cut }),
  ];
}

/** The name on a plate, centred in the box: `name` is the text of the name. */
export function cutName(shape: PlayerCut, name: StyleNode): StyleNode {
  const spec = shape.name;
  return {
    type: 'group',
    id: 'name-block',
    visible: 'var(--name) and player.name != null',
    children: [
      {
        type: 'group',
        id: 'name-row',
        y: spec.y,
        width: 'box.width',
        height: spec.height,
        layout: { direction: 'row', gap: 0, align: 'center' },
        children: [
          cutChip('name-chip', {
            height: spec.height,
            cut: spec.cut,
            pad: spec.pad,
            fill: 'theme.surface',
            children: [name],
          }),
        ],
      },
    ],
  };
}

/** The ring and the arc of the mark before the global rank, in a square 16 px wide. */
function globe(y: number): StyleNode {
  const ring = { width: 2, colour: 'theme.text', align: 'center' };
  return {
    type: 'group',
    id: 'globe',
    width: 16,
    height: 16,
    children: [
      {
        type: 'ellipse',
        id: 'globe-ring',
        x: 1.5,
        y: 1.5 + y,
        width: 13,
        height: 13,
        stroke: ring,
      },
      {
        type: 'ellipse',
        id: 'globe-arc',
        x: 5.4,
        y: 1.5 + y,
        width: 5.2,
        height: 13,
        stroke: { ...ring, width: 1.5 },
      },
    ],
  };
}

/** The country code on a small tag in the accent. */
function countryTag(tokens: SetTokens, shape: PlayerCut): StyleNode {
  const { tag } = shape;
  return {
    type: 'group',
    id: 'country-tag',
    visible: CODE_ON,
    y: tag.y,
    hug: true,
    padding: [0, tag.padX, 0, tag.padX],
    children: [
      { type: 'rect', id: 'country-tag-fill', width: '100%', height: '100%', fill: 'theme.accent' },
      { type: 'rect', id: 'country-tag-rule', x: 0, y: 0, width: 0, height: tag.height },
      {
        ...onChip(
          setText(tokens, {
            id: 'country-code',
            text: '{player.country}',
            y: tag.height / 2,
            font: 'theme.body',
            size: tag.size,
            weight: tag.weight,
            colour: CUT_ON_ACCENT,
            letterSpacing: `theme.letterSpacing * ${tag.size}`,
          }),
        ),
        uppercase: 'theme.uppercase',
      },
    ],
  };
}

/** One rank: a row `rank.width` wide that holds the plate at its end next to the picture. */
function rankRow(
  shape: PlayerCut,
  spec: {
    readonly id: string;
    readonly x: number;
    readonly align: 'start' | 'end';
    readonly visible: string;
    readonly chip: StyleNode;
  },
): StyleNode {
  const { rank } = shape;
  return {
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    children: [
      {
        type: 'group',
        id: `${spec.id}-row`,
        x: spec.x,
        y: rank.y,
        width: rank.width,
        height: rank.height,
        layout: { direction: 'row', gap: 0, align: spec.align },
        children: [spec.chip],
      },
    ],
  };
}

/**
 * The two ranks on plates beside the picture: the country rank with its tag to the left, the global
 * rank with a globe to the right.
 */
export function cutRanks(tokens: SetTokens, shape: PlayerCut): StyleNode[] {
  const { rank } = shape;
  const flag = playerFlag(tokens);
  // The room of the number beside the flag: what it has beside the code's tag, about 2 characters.
  const beside = rank.countryMax + 2 * shape.tag.padX + Math.round(1.5 * shape.tag.size);
  const number = (id: string, text: string, maxWidth: number | string): StyleNode =>
    setText(tokens, {
      id,
      text,
      y: rank.height / 2,
      size: rank.size,
      weight: rank.weight,
      maxWidth,
      shrink: 'both',
    });
  const line = (id: string, children: StyleNode[]): StyleNode => ({
    type: 'group',
    id,
    x: 0,
    y: 0,
    height: rank.height,
    layout: { direction: 'row', gap: rank.gap },
    children,
  });
  const chip = (id: string, inside: StyleNode): StyleNode =>
    cutChip(id, {
      height: rank.height,
      cut: rank.cut,
      pad: rank.pad,
      fill: 'theme.surface',
      children: [inside],
    });
  return [
    rankRow(shape, {
      id: 'country-rank',
      x: 0,
      align: 'end',
      visible: 'var(--ranks) and player.countryRank != null',
      chip: chip(
        'country-chip',
        line('country-line', [
          countryTag(tokens, shape),
          flagAt(flag, shape.tag.y + shape.tag.height / 2),
          number(
            'country-rank-number',
            "{'#' + thousands(player.countryRank)}",
            roomBeside(flag, beside, rank.countryMax),
          ),
        ]),
      ),
    }),
    rankRow(shape, {
      id: 'global-rank',
      x: rank.rightX,
      align: 'start',
      visible: 'var(--ranks) and player.globalRank != null',
      chip: chip(
        'global-chip',
        line('global-line', [
          globe(shape.globeY),
          number('global-rank-number', "{'#' + thousands(player.globalRank)}", rank.globalMax),
        ]),
      ),
    }),
  ];
}
