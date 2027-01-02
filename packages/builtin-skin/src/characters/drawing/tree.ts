/** A drawing: shapes filled with tones, in groups that move, cut, blur or fade what they hold. */

import type { Matrix } from './matrix.ts';
import type { Point } from './points.ts';

/** What a colour is made of: shares of named ones and of fixed ones (`#rrggbb`), 1 together. */
export type Tone = Readonly<Record<string, number>>;

export interface Stop {
  readonly at: number;
  readonly tone: Tone;
  /** 1 by default. */
  readonly alpha?: number;
}

/** From one point to another, or from the middle of an ellipse to its edge. */
export type Blend =
  | { readonly from: Point; readonly to: Point; readonly stops: readonly Stop[] }
  | { readonly centre: Point; readonly radii: Point; readonly stops: readonly Stop[] };

export type Paint = Tone | Blend;

export const isBlend = (paint: Paint): paint is Blend => Array.isArray(paint.stops);

export interface Shape {
  readonly kind: 'shape';
  readonly rings: readonly (readonly Point[])[];
  readonly paint: Paint;
}

export interface GroupLook {
  readonly move?: Matrix;
  /** Only what lies inside these rings is seen. */
  readonly inside?: readonly (readonly Point[])[];
  readonly opacity?: number;
  /** The standard deviation of the blur, in the drawing's units. */
  readonly blur?: number;
}

export interface Group extends GroupLook {
  readonly kind: 'group';
  readonly children: readonly Drawing[];
}

export type Drawing = Shape | Group;

const STEPS_PER_UNIT = 10;
/** Rounded, so that the last digits of sines and powers on another machine never reach a pixel. */
const rounded = (ring: readonly Point[]): Point[] =>
  ring.map(([x, y]) => [
    Math.round(x * STEPS_PER_UNIT) / STEPS_PER_UNIT,
    Math.round(y * STEPS_PER_UNIT) / STEPS_PER_UNIT,
  ]);

/** One shape of `rings` together: inside is where they go round more one way than the other. */
export const fillAll = (rings: readonly (readonly Point[])[], paint: Paint): Shape => ({
  kind: 'shape',
  rings: rings.map(rounded),
  paint,
});

export const fill = (ring: readonly Point[], paint: Paint): Shape => fillAll([ring], paint);

export const group = (children: readonly Drawing[], look: GroupLook = {}): Group => ({
  kind: 'group',
  children,
  ...look,
  ...(look.inside === undefined ? {} : { inside: look.inside.map(rounded) }),
});

export const cutTo = (ring: readonly Point[], children: readonly Drawing[]): Group =>
  group(children, { inside: [ring] });

export const solid = (colour: string): Tone => ({ [colour]: 1 });
