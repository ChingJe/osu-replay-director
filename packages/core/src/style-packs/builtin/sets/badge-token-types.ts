/** The tokens of the difficulty badge (`stars-badge.ts`): the star rating on the colour of its difficulty. */

import type { PlateInk } from './token-types.ts';

export interface BadgeTokens {
  readonly shape: BadgeShape;
}

/** How a set draws the badge, by `kind`; Hairline has none. */
export type BadgeShape =
  BadgePlain | BadgeBlocks | BadgeSlabs | BadgePaper | BadgeBracket | BadgeCut;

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

/** The rating: where it starts (or ends, when `align` is `right`), its middle line and its size, px. */
export interface BadgeNumber {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly align?: 'right';
  /** A rating wider than this is written smaller. */
  readonly room: number;
}

export interface BadgeStar {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly inner: number;
}

/** A block of the colour with the star on it and a bar of the colour along the bottom, the rating on the surface. */
export interface BadgeBlocks {
  readonly kind: 'blocks';
  readonly blockWidth: number;
  readonly edgeHeight: number;
  readonly star: BadgeStar;
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

/** A leaning plate with a coin over its left end, the star cut out of the coin. */
export interface BadgeSlabs {
  readonly kind: 'slabs';
  readonly plate: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly lean: number;
    /** How far down and right its hard shadow is. */
    readonly drop: number;
  };
  readonly coin: { readonly side: number; readonly ring: number; readonly drop: number };
  readonly star: BadgeStar;
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

/** A slip of paper with a stub of the colour at its left end, the rating on the paper. */
export interface BadgePaper {
  readonly kind: 'paper';
  readonly secondInk: string;
  /** How far down and right of the paper the second ink is. */
  readonly off: number;
  readonly width: number;
  readonly height: number;
  readonly stubWidth: number;
  readonly star: BadgeStar;
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

/** A cell of the colour in corner brackets, with a label and the rating and no star. */
export interface BadgeBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  /** How far inside the brackets the cell is, and the colour of its thin line. */
  readonly cell: { readonly inset: number; readonly line: string };
  readonly label: { readonly x: number; readonly y: number; readonly size: number };
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

/** A plate with cut corners, one flat facet lighter and one darker, and a diamond. */
export interface BadgeCut {
  readonly kind: 'cut';
  readonly cut: number;
  readonly line: string;
  readonly facets: readonly {
    readonly id: string;
    readonly points: readonly (readonly [number, number])[];
    readonly fill: string;
  }[];
  readonly diamond: { readonly x: number; readonly y: number; readonly side: number };
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}
