/** The tokens of the difficulty badge (`stars-badge.ts`): the star rating on the colour of its difficulty. */

import type { PlateInk } from './token-types.ts';

export interface BadgeTokens {
  readonly shape: BadgeShape;
}

/** How a set draws the badge, by `kind`. */
export type BadgeShape = BadgePlain;

/** A leaning plate with a star and the rating on it. */
export interface BadgePlain {
  readonly kind: 'plain';
  /** How far the plate's sides lean, px. */
  readonly lean: number;
  /** The star: its middle across, and the radius of its points and of its inner corners. */
  readonly star: { readonly x: number; readonly radius: number; readonly inner: number };
  /** Where the rating starts. */
  readonly numberX: number;
  /** The ink on the plate, whose colour is the difficulty's or the accent. */
  readonly ink: PlateInk;
}
