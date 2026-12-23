import type { PlateInk } from './token-types.ts';

export interface BadgeTokens {
  readonly shape: BadgeShape;
}

export type BadgeShape =
  BadgePlain | BadgeBlocks | BadgeSlabs | BadgePaper | BadgeBracket | BadgeCut;

export interface BadgePlain {
  readonly kind: 'plain';
  readonly lean: number;
  readonly star: { readonly x: number; readonly radius: number; readonly inner: number };
  readonly numberX: number;
  readonly ink: PlateInk;
}

export interface BadgeNumber {
  /** Where the rating starts, or ends when `align` is `right`. */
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

export interface BadgeBlocks {
  readonly kind: 'blocks';
  readonly blockWidth: number;
  readonly edgeHeight: number;
  readonly star: BadgeStar;
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

export interface BadgeSlabs {
  readonly kind: 'slabs';
  readonly plate: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly lean: number;
    readonly drop: number;
  };
  readonly coin: { readonly side: number; readonly ring: number; readonly drop: number };
  readonly star: BadgeStar;
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

export interface BadgePaper {
  readonly kind: 'paper';
  readonly secondInk: string;
  readonly off: number;
  readonly width: number;
  readonly height: number;
  readonly stubWidth: number;
  readonly star: BadgeStar;
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

export interface BadgeBracket {
  readonly kind: 'bracket';
  readonly arm: number;
  readonly cell: { readonly inset: number; readonly line: string };
  readonly label: { readonly x: number; readonly y: number; readonly size: number };
  readonly number: BadgeNumber;
  readonly ink: PlateInk;
}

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
