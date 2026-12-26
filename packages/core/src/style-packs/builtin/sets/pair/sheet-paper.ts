/** The paper and the two inks of Riso, and the writing on them. */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairSheets } from '../variant-token-types.ts';
import { onBaseline } from '../vertical/geometry.ts';
import { onSide } from './around.ts';
import type { Side } from './compare-vars.ts';
import { cap } from './parts.ts';
import type { Rect } from './parts.ts';

export const SIDES: readonly Side[] = ['left', 'right'];
export const ACCENT = 'theme.accent';
export const PAPER = 'theme.surface';
export const INK = 'theme.text';
export const QUIET = 'theme.muted';
export const WEIGHT = 900;
/** The smallest a text of a video watched on a phone is drawn, px. */
export const SMALLEST = 28;

export const inkOf = (side: Side, { secondInk }: PairSheets): string =>
  side === 'left' ? ACCENT : secondInk;

/** The ink of the play a style stands for, and the other one. */
export const ownInk = ({ secondInk }: PairSheets): string =>
  `${onSide('left')} ? ${ACCENT} : ${secondInk}`;
export const otherInk = ({ secondInk }: PairSheets): string =>
  `${onSide('left')} ? ${secondInk} : ${ACCENT}`;

/** To the outer side of the picture from a plate: leftwards for the left play. */
const outwards = (by: number): string => `${onSide('left')} ? -${by} : ${by}`;

export const fill = (
  id: string,
  rect: Rect | Readonly<Record<string, number | string>>,
  colour: string,
): StyleNode => ({
  type: 'rect',
  id,
  ...rect,
  fill: colour,
});

/** A rectangle of paper with `ink` slipped `dx`, `dy` behind it. */
export const sheet = (
  id: string,
  { x, y, width, height }: Rect,
  ink: string,
  dx: number | string,
  dy: number,
): StyleNode[] => [
  {
    type: 'rect',
    id: `${id}-ink`,
    x: typeof dx === 'number' ? x + dx : dx,
    y: y + dy,
    width,
    height,
    fill: ink,
  },
  fill(`${id}-paper`, { x, y, width, height }, PAPER),
];

export interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number;
  readonly weight?: number;
  readonly align?: 'center';
  readonly colour?: string;
}

/** A writing of the style, on paper or ink of its own. */
export const words = (tokens: SetTokens, spec: Words): StyleNode =>
  onChip(cap(onBaseline(setText(tokens, { weight: WEIGHT, ...spec }))));

export interface Chip {
  readonly height: number;
  readonly pad: number;
  /** How far the ink stands to the outer side, and down. */
  readonly off: number;
  readonly drop: number;
  readonly ink: string;
}

/** A strip of paper as wide as `children`, the ink of the side behind it. */
export const chip = (id: string, spec: Chip, children: readonly StyleNode[]): StyleNode => {
  const { height, pad, off, drop, ink } = spec;
  const whole = { width: '100%', height };
  return {
    type: 'group',
    id,
    hug: true,
    height,
    padding: [0, pad, 0, pad],
    children: [
      { type: 'rect', id: `${id}-strut`, x: pad, width: 0, height },
      { type: 'rect', id: `${id}-ink`, x: outwards(off), y: drop, ...whole, fill: ink },
      fill(`${id}-paper`, whole, PAPER),
      ...children,
    ],
  };
};

/* The comparison beside each other: a frame of paper round each playfield, the overprint and the
   tickets under them. */
