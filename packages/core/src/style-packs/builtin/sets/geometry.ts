/**
 * The boxes of the twelve information elements in the 1920 by 1080 reference frame, the same for
 * every set of styles: a pack's natural size is its box and its place is the box's position, so
 * that a set is applied at scale 1 and the elements of different sets fit the same layout.
 * Every box lies outside the playfield (x 384–1536, y 126–990 when the layout does not move it):
 * the top strip above it, a column either side of it, the strip below it.
 */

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
