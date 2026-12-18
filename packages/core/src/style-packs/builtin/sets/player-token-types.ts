/** The tokens of the player element: the picture, the name and the shapes the ranks stand in. Part of `SetTokens`. */

import type { PlayerPaper } from './paper-token-types.ts';

/** The places in the player element, in px of its box. */
export interface PlayerInfoTokens {
  /** The picture's side and place (its middle is the box's middle line), its radius. */
  readonly avatar: {
    readonly x: number;
    readonly y: number;
    readonly side: number;
    readonly radius: number;
  };
  /** The size and weight of the initial that stands in for the picture. */
  readonly initialSize: number;
  readonly initialWeight: number;
  /** The middle line of the name, and its size. */
  readonly nameY: number;
  readonly nameSize: number;
  readonly nameWeight: number;
  readonly shape:
    | PlayerPlain
    | PlayerBlocks
    | PlayerStacked
    | PlayerRing
    | PlayerPaper
    | PlayerBracket
    | PlayerCut;
}

/**
 * The picture in corner brackets `frame.offset` px outside it (arms `frame.arm` long), the name in
 * capitals `nameSpacing` px apart, the country code in the accent and the country rank in a row
 * `leftWidth` wide from the box's left edge, and the globe mark with the global rank in a row
 * `rightWidth` wide from `rightX`; the ranks are `rankSize` px high on the line `rankY`.
 */
export interface PlayerBracket {
  readonly kind: 'bracket';
  readonly frame: { readonly offset: number; readonly arm: number };
  readonly nameSpacing: number;
  readonly rankY: number;
  readonly rankSize: number;
  readonly codeSize: number;
  readonly leftWidth: number;
  readonly rightX: number;
  readonly rightWidth: number;
}

/**
 * The picture is a circle in a ring of the accent `ring` px wide, outside the picture, that swells
 * with the beat (`pulse`: how much, as a share of its size, at the beat's start), and an outer
 * ring, `kiaiRing` px wide, that swells away from it and fades out on every beat of a kiai
 * section; the outer ring grows by `kiaiGrowth` (a share of its size) over a beat and starts
 * `kiaiGap` px outside the picture's ring. Each rank is a slanted light block `rank.width` by
 * `rank.height` (its middle on the line `rank.y`, `rank.edge` px from the box's end) with its
 * number, `rank.lean` px of slant and its text `rank.size` px high, in the ink of the plates.
 */
export interface PlayerRing {
  readonly kind: 'ring';
  readonly ring: number;
  readonly pulse: number;
  readonly kiaiRing: number;
  readonly kiaiGrowth: number;
  readonly kiaiGap: number;
  readonly rank: {
    readonly width: number;
    readonly height: number;
    readonly y: number;
    readonly edge: number;
    readonly lean: number;
    readonly size: number;
  };
}

/**
 * A player drawn on nothing: the ranks stand `rankGap` from the picture, on `rankY`, the country
 * rank with the country code in a `tag` (its size, its radius and the size of the code).
 */
export interface PlayerPlain {
  readonly kind: 'plain';
  readonly rankGap: number;
  readonly rankY: number;
  readonly tag: {
    readonly width: number;
    readonly height: number;
    readonly radius: number;
    readonly codeSize: number;
  };
}

/**
 * The ranks each a number (`numberSize` px, on the line `numberY`) under a small label that
 * names it (on the line `labelY`), centred `offset` px either side of the picture's middle; the
 * country code is part of its label. The picture has no frame and the name stands on nothing.
 */
export interface PlayerStacked {
  readonly kind: 'stacked';
  readonly offset: number;
  readonly labelY: number;
  readonly numberY: number;
  readonly numberSize: number;
}

/**
 * The picture has a frame (`pad` px of the surface round it) with a bar of the accent under it,
 * the name stands on a block, and each rank on a raised block `rankGap` from the frame with its
 * small label (the country code, "GLOBAL").
 */
export interface PlayerBlocks {
  readonly kind: 'blocks';
  readonly rankGap: number;
  readonly pad: number;
  readonly bar: number;
  readonly name: { readonly width: number; readonly height: number };
  readonly rank: {
    readonly width: number;
    readonly y: number;
    readonly height: number;
    /** The gap between the number and its label, and the padding at either end of the block. */
    readonly gap: number;
    readonly pad: number;
    /** What the labels may take of the block (the number is squeezed to the rest). */
    readonly labels: { readonly country: number; readonly global: number };
  };
}

/**
 * The picture has a frame (`frame.pad` px of the surface round it, its top left cut `frame.cut`
 * px with the accent in the cut), the name stands on a plate that hugs it (`name`: its row's top
 * `y`, the plate `height` high with its corners cut `cut` px and `pad` px at either side, the
 * text's size, weight and the width it is squeezed to), and each rank on a plate of the same
 * kind (`rank`: the row's top `y`, the plates `height` high, a row `width` wide beside the
 * picture, the global one from `rightX`) with the country code on a tag (`tag`) and the globe
 * mark `globeY` px down; the numbers are squeezed to `countryMax` and `globalMax`.
 */
export interface PlayerCut {
  readonly kind: 'cut';
  readonly frame: { readonly pad: number; readonly cut: number };
  readonly name: {
    readonly y: number;
    readonly height: number;
    readonly cut: number;
    readonly pad: number;
    readonly size: number;
    readonly weight: number;
    readonly maxWidth: number;
  };
  readonly rank: {
    readonly y: number;
    readonly height: number;
    readonly width: number;
    readonly rightX: number;
    readonly cut: number;
    readonly pad: number;
    readonly gap: number;
    readonly size: number;
    readonly weight: number;
    readonly countryMax: number;
    readonly globalMax: number;
  };
  readonly tag: {
    readonly height: number;
    readonly padX: number;
    readonly y: number;
    readonly size: number;
    readonly weight: number;
  };
  readonly globeY: number;
}
