/**
 * The boxes of the twelve information elements in the 1920 by 1080 reference frame, the same for
 * every set of styles: a pack's natural size is its box and its place is the box's position, so
 * that the elements of different sets fit the same layout. A set's layout preset puts most of
 * them there at scale 1, and the side blocks smaller at the frame's edges (`SET_LAYOUT_RECTS`).
 * Every box lies outside the playfield (x 384–1536, y 126–990 when the layout does not move it):
 * the top strip above it, a column either side of it, the strip below it.
 */

import { REFERENCE_FRAME } from '../../../styles/reference-frame.ts';

export interface SetBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The elements of a set, by type: the box each one's pack is drawn in. This is the one list of
 * the twelve elements: its order is the order of a set's packs and of its layout preset.
 */
export const SET_BOXES = {
  health: { x: 460, y: 0, width: 1000, height: 64 },
  playerInfo: { x: 770, y: 0, width: 380, height: 124 },
  stars: { x: 470, y: 38, width: 140, height: 36 },
  bpm: { x: 614, y: 38, width: 150, height: 36 },
  score: { x: 1156, y: 38, width: 160, height: 36 },
  accuracy: { x: 1320, y: 38, width: 130, height: 36 },
  strainGraph: { x: 20, y: 136, width: 344, height: 162 },
  leaderboard: { x: 16, y: 304, width: 348, height: 400 },
  keys: { x: 1560, y: 396, width: 320, height: 104 },
  combo: { x: 560, y: 1000, width: 240, height: 56 },
  hitError: { x: 816, y: 1000, width: 288, height: 56 },
  pp: { x: 1120, y: 1000, width: 240, height: 56 },
} as const satisfies Record<string, SetBox>;

export type SetElementType = keyof typeof SET_BOXES;

/** The twelve element types, in the order of `SET_BOXES`. */
export const SET_ELEMENT_TYPES = Object.keys(SET_BOXES) as readonly SetElementType[];

/** What a pack of the set needs as its `box` and `place`. */
export function boxAndPlace(type: SetElementType): {
  readonly box: { readonly width: number; readonly height: number };
  readonly place: { readonly x: number; readonly y: number };
} {
  const { x, y, width, height } = SET_BOXES[type];
  return { box: { width, height }, place: { x, y } };
}

/**
 * The scale of the side blocks in a set's layout preset. A hit circle on the playfield's edge
 * reaches past it by its radius: at CS 4 about 82 px, so the circles cover x 302–1618. At this
 * scale the left column (flush with the frame's left edge) ends at x 304.5 and the keys (20 px
 * from the right edge) start at x 1620, so that only circles on the very edge touch them.
 */
const SIDE_SCALE = 0.875;

/** The middle line the two side blocks share: that of the keys at their natural place. */
const SIDE_MIDDLE = SET_BOXES.keys.y + SET_BOXES.keys.height / 2;

/** `type`'s box at `SIDE_SCALE`, its left edge at `x` and its top at `y`. */
function sideRect(type: SetElementType, x: number, y: number): SetBox {
  const { width, height } = SET_BOXES[type];
  return { x, y, width: width * SIDE_SCALE, height: height * SIDE_SCALE };
}

/** The left column: the strain graph over the leaderboard, with the gap their boxes have. */
const COLUMN = (() => {
  const { strainGraph, leaderboard } = SET_BOXES;
  const gap = (leaderboard.y - strainGraph.y - strainGraph.height) * SIDE_SCALE;
  const height = (strainGraph.height + leaderboard.height) * SIDE_SCALE + gap;
  const top = Math.round(SIDE_MIDDLE - height / 2);
  return {
    strainGraph: sideRect('strainGraph', 0, top),
    leaderboard: sideRect('leaderboard', 0, top + strainGraph.height * SIDE_SCALE + gap),
  };
})();

const KEYS_RIGHT_MARGIN = 20;

/**
 * Where a set's layout preset puts each element: in its box, except for the side blocks, which
 * are scaled (keeping their proportions) and moved out to the frame's edges, as far from the
 * playfield's circles as the frame allows, and centred on one line (their tops on whole pixels).
 */
export const SET_LAYOUT_RECTS: Readonly<Record<SetElementType, SetBox>> = {
  ...SET_BOXES,
  ...COLUMN,
  keys: sideRect(
    'keys',
    REFERENCE_FRAME.width - KEYS_RIGHT_MARGIN - SET_BOXES.keys.width * SIDE_SCALE,
    Math.round(SIDE_MIDDLE - (SET_BOXES.keys.height * SIDE_SCALE) / 2),
  ),
};
