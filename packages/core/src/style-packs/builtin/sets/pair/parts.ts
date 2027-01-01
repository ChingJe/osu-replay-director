/** Shapes and texts that more than one look draws two plays with. */

import type { StyleNode } from '../../../types.ts';
import { OWN_SPEED, less } from '../../shared.ts';
import type { SetTokens } from '../token-types.ts';
import { playerMods } from '../vertical/top-parts.ts';

/** The smallest a text of a video watched on a phone is drawn, px. */
export const SMALLEST = 28;

/** The colour of the edge under what stands on the picture without a plate. */
export const EDGE = '#000000';

export const EDGE_WIDTH = 1.5;

/** `value`, `by` further on: a number stays one. */
export const shifted = (value: number | string, by: number): number | string =>
  typeof value === 'number' ? value + by : `${value} + ${by}`;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A dark line round `rect`, which has the picture under it. */
export const edgeOf = (
  id: string,
  { x, y, width, height }: Readonly<Record<keyof Rect, number | string>>,
  colour: string = EDGE,
): StyleNode => ({
  type: 'rect',
  id: `${id}-edge`,
  x: less(x, EDGE_WIDTH),
  y: less(y, EDGE_WIDTH),
  width: less(width, -2 * EDGE_WIDTH),
  height: less(height, -2 * EDGE_WIDTH),
  stroke: { width: EDGE_WIDTH, colour },
  outlineEdge: { auto: true },
});

/** `text` taking up no more height than its capitals, so that it does not stretch a plate. */
export const cap = (text: StyleNode): StyleNode => ({ ...text, textEdge: 'cap' });

export interface ModPlates {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly gap: number;
  readonly radius?: number;
  readonly fill?: string;
  readonly speed: { readonly lead: number; readonly width: number; readonly plate?: StyleNode };
  /** Of the acronym; 800 where left out. */
  readonly weight?: number;
  /** The colour of the acronym; the ink of the set's small plates where left out. */
  readonly ink?: string;
  /** Between the letters of an acronym, `em`. */
  readonly spacing?: string;
  /** What is under the acronym; a rect of `radius` and `fill` where left out. */
  readonly plate?: StyleNode;
  /** Whether a `plate` given here is filled, so that the acronym on it needs no edge. */
  readonly filled?: true;
}

/** A small plate for each mod, and the play's own speed after the mod that sets it. */
export function modPlates(tokens: SetTokens, spec: ModPlates): StyleNode {
  const { width, height, size, gap, radius = 0, fill, speed, ink, spacing } = spec;
  const plate: StyleNode = {
    type: 'rect',
    width,
    height,
    radius,
    ...(fill === undefined ? {} : { fill }),
  };
  return playerMods(tokens, {
    ...(spec.plate === undefined || spec.filled === true ? { filled: true } : {}),
    width,
    height,
    size,
    gap,
    speed,
    weight: spec.weight ?? 800,
    ...(ink === undefined ? {} : { ink }),
    ...(spacing === undefined ? {} : { spacing }),
    plate: spec.plate ?? plate,
  });
}

/** How wide `modPlates` of the play's mods is, px: an expression. */
export const modsRoom = ({
  width,
  gap,
  speed,
}: Pick<ModPlates, 'width' | 'gap' | 'speed'>): string =>
  `(length(play.modList) ?? 0) * ${width + gap} + (${OWN_SPEED} ? ${speed.lead + speed.width} : 0)`;

/** A rule across the frame, and the dark edge that shows over and under it. */
export const ruleAcross = (
  id: string,
  { y, width, height }: Omit<Rect, 'x'>,
  colours: { readonly fill: string; readonly edge: string },
): { readonly edge: StyleNode; readonly rule: StyleNode } => ({
  edge: {
    type: 'rect',
    id: `${id}-edge`,
    y: y - EDGE_WIDTH,
    width,
    height: height + 2 * EDGE_WIDTH,
    fill: colours.edge,
    outlineEdge: { auto: true },
  },
  rule: { type: 'rect', id, y, width, height, fill: colours.fill },
});

/** A rectangle whose place across and width may follow the data. */
export interface LiveRect {
  readonly x: number | string;
  readonly y: number;
  readonly width: number | string;
  readonly height: number;
}
