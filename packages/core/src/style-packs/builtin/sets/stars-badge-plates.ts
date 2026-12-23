/** The difficulty badge (`stars-badge.ts`) as each look but the plain one draws it. */

import type { StyleNode } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { cutPlate, diamondMark } from '../cut-draw.ts';
import { starPoints } from '../shared.ts';
import type {
  BadgeBlocks,
  BadgeBracket,
  BadgeCut,
  BadgeNumber,
  BadgePaper,
  BadgeSlabs,
  BadgeStar,
} from './badge-token-types.ts';
import { boxAndPlace } from './geometry.ts';
import { paperPlate } from './paper.ts';
import { plateInk, setLabel, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The colour of the difficulty, or the accent. */
const COLOUR = 'var(--plate)';

const { width: WIDTH, height: HEIGHT } = boxAndPlace('stars').box;

function star(shape: BadgeStar, fill: string): StyleNode {
  const { x, y, radius, inner } = shape;
  return { type: 'polygon', id: 'star', x, y, fill, points: starPoints(radius, inner) };
}

function rating(tokens: SetTokens, shape: BadgeNumber, colour: string): StyleNode {
  const { room, ...place } = shape;
  return setText(tokens, {
    id: 'value',
    text: '{stars.text}',
    ...place,
    weight: tokens.numberWeight,
    colour,
    tabular: true,
    shadow: false,
    maxWidth: room,
    shrink: 'both',
  });
}

export function blocksBadge(tokens: SetTokens, shape: BadgeBlocks): StyleNode[] {
  const { blockWidth, edgeHeight } = shape;
  return [
    { type: 'rect', id: 'plate', width: WIDTH, height: HEIGHT, fill: 'theme.surface' },
    { type: 'rect', id: 'colour', width: blockWidth, height: HEIGHT, fill: COLOUR },
    {
      type: 'rect',
      id: 'edge',
      x: blockWidth,
      y: HEIGHT - edgeHeight,
      width: WIDTH - blockWidth,
      height: edgeHeight,
      fill: COLOUR,
    },
    star(shape.star, plateInk(COLOUR, shape.ink)),
    rating(tokens, shape.number, 'theme.text'),
  ];
}

export function slabsBadge(tokens: SetTokens, shape: BadgeSlabs): StyleNode[] {
  const { plate, coin } = shape;
  const ink = plateInk(COLOUR, shape.ink);
  const slab = (id: string, drop: number, fill: string): StyleNode => ({
    ...slantedPlate(tokens, {
      id,
      side: 'left',
      width: plate.width,
      height: plate.height,
      fill,
      lean: plate.lean,
    }),
    x: plate.x + drop,
    y: plate.y + drop,
  });
  return [
    slab('plate-shadow', plate.drop, '#000000'),
    {
      type: 'ellipse',
      id: 'coin-shadow',
      x: coin.drop,
      y: coin.drop,
      width: coin.side,
      height: coin.side,
      fill: '#000000',
    },
    slab('plate', 0, COLOUR),
    {
      type: 'ellipse',
      id: 'coin',
      width: coin.side,
      height: coin.side,
      fill: ink,
      stroke: { width: coin.ring, colour: COLOUR },
    },
    star(shape.star, COLOUR),
    rating(tokens, shape.number, ink),
  ];
}

export function paperBadge(tokens: SetTokens, shape: BadgePaper): StyleNode[] {
  const { width, height, off, stubWidth } = shape;
  return [
    paperPlate(shape, 'plate', { width, height, off }),
    { type: 'rect', id: 'colour', width: stubWidth, height, fill: COLOUR },
    star(shape.star, plateInk(COLOUR, shape.ink)),
    rating(tokens, shape.number, 'theme.text'),
  ];
}

export function bracketBadge(tokens: SetTokens, shape: BadgeBracket): StyleNode[] {
  const { cell, label } = shape;
  const ink = plateInk(COLOUR, shape.ink);
  const plain: SetTokens = { ...tokens, outline: null };
  return [
    brackets('frame', { width: WIDTH, height: HEIGHT, arm: shape.arm }),
    {
      type: 'rect',
      id: 'cell',
      x: cell.inset,
      y: cell.inset,
      width: WIDTH - 2 * cell.inset,
      height: HEIGHT - 2 * cell.inset,
      fill: COLOUR,
      stroke: { width: 1, colour: cell.line },
    },
    setLabel(plain, { id: 'label', text: 'Star', ...label, colour: ink, fitsSpacing: true }),
    rating(plain, shape.number, ink),
  ];
}

export function cutBadge(tokens: SetTokens, shape: BadgeCut): StyleNode[] {
  const { cut, line, diamond } = shape;
  const ink = plateInk(COLOUR, shape.ink);
  return [
    cutPlate('plate', { width: WIDTH, height: HEIGHT, cut, fill: COLOUR, line }),
    ...shape.facets.map(({ id, points, fill }): StyleNode => ({
      type: 'polygon',
      id,
      points: points.map((point) => [...point]),
      fill,
    })),
    {
      type: 'group',
      id: 'diamond',
      x: diamond.x,
      y: diamond.y,
      children: diamondMark('star', { side: diamond.side, fill: ink, ring: COLOUR }),
    },
    rating(tokens, shape.number, ink),
  ];
}
