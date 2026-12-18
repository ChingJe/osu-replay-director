/** The tokens of the keys element: a row's places and the shape of its trail, speed and key. Part of `SetTokens`. */

import type { KeysPaper } from './paper-token-types.ts';
import type { PlateInk } from './token-types.ts';

/** The places in a keys row, in px of its box: the trail, the speed, the key's bar and the count. */
export interface KeysTokens {
  /** A row's height and the gap between the two rows. */
  readonly row: { readonly height: number; readonly gap: number };
  /**
   * The trail's width, its blocks' inset from the row's top and bottom, the smallest block, the
   * corner radius of a block, and how much of its strength a block loses on its way to the left
   * edge (0–1).
   */
  readonly trail: {
    readonly width: number;
    readonly inset: number;
    readonly minimum: number;
    readonly radius: number;
    readonly fade: number;
  };
  /** The size and weight of the speed text, and where it ends. */
  readonly speedSize: number;
  readonly speedWeight: number;
  readonly speedRight: number;
  /**
   * Where the unit of the speed starts when it is a small label after the number (null: it is part of
   * the number's text).
   */
  readonly speedUnit: { readonly x: number } | null;
  /**
   * The key's bar, which lights while the key is down: where it is and how large. Null: the
   * shape has a button of its own for that.
   */
  readonly bar: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  /**
   * The count column: where it starts, how wide it is, the count's size, how far the count lies
   * above the row's middle, and how far the key's name lies below it (null: the name is not
   * written).
   */
  readonly count: {
    readonly x: number;
    readonly width: number;
    readonly size: number;
    readonly lift: number;
    readonly labelDrop: number | null;
    /** How far the count's right edge is from the column's. */
    readonly inset: number;
  };
  readonly shape: KeysPlain | KeysBlocks | KeysChips | KeysPaper | KeysBracket | KeysCut;
}

/**
 * A thin line (`track`: its place from the row's left edge and top, in `track.colour`) with a tick
 * at every press where it began, `tick` px wide, fading with its age by the trail's fade; the
 * speed (`speed.x` from the box's left edge, `speed.width` wide, `speed.unitSize` the unit) and
 * the key in corner brackets: a box `key.width` by `key.height` at `key.y` that lights while the
 * key is down (`key.pressed`), with the key's name (`key.nameSize`, `key.nameSpacing` the share of
 * the letter spacing) at `key.nameX` and the count in the box's right part.
 */
export interface KeysBracket {
  readonly kind: 'bracket';
  readonly track: { readonly x: number; readonly y: number; readonly colour: string };
  readonly tick: { readonly width: number };
  readonly speed: {
    readonly x: number;
    readonly width: number;
    readonly gap: number;
    readonly room: number;
    readonly unitY: number;
    readonly unitSize: number;
  };
  readonly key: {
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly arm: number;
    readonly pressed: string;
    readonly nameX: number;
    readonly nameSize: number;
    readonly nameSpacing: number;
    readonly countRoom: number;
    readonly countLeast: number;
  };
}

/** A row whose speed and count stand on nothing. */
export interface KeysPlain {
  readonly kind: 'plain';
}

/** A row whose speed and count stand on blocks of `fill`: the count's is its column, the speed's is `speed`. */
export interface KeysBlocks {
  readonly kind: 'blocks';
  readonly fill: string;
  readonly speed: { readonly x: number; readonly width: number };
}

/**
 * A row whose trail is slanted blocks (`lean` px), whose speed stands on a slanted plate of the
 * surface (`speed`: its place and size, its lean) and whose key is a round button `side` px wide
 * with a ring `ring` px wide in the text colour, that the key's name is written on (`size` px
 * high); the ring is inside the button's `side`. While the key is down the button is filled with
 * the accent, its name goes into `heldInk` and it shrinks to `heldScale` of its size.
 */
export interface KeysChips {
  readonly kind: 'chips';
  readonly lean: number;
  readonly speed: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly lean: number;
  };
  readonly button: {
    readonly x: number;
    readonly side: number;
    readonly ring: number;
    readonly size: number;
    readonly heldScale: number;
    readonly heldInk: PlateInk;
  };
}

/**
 * The trail is a row of triangles `tick` px wide pointing at the key (as high as the trail's
 * blocks, their point on the middle line), one for each press at the place where it began; the
 * speed and the count stand on one plate that starts at `plate.x` from the box's left edge,
 * `plate.width` wide, with its top left and bottom right corners cut `plate.cut` px and a thin
 * outline.
 */
export interface KeysCut {
  readonly kind: 'cut';
  readonly tick: number;
  readonly plate: { readonly x: number; readonly width: number; readonly cut: number };
}
