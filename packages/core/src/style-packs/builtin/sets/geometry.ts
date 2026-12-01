/**
 * The boxes of the twelve information elements in the 1920 by 1080 reference frame, the same for
 * every set of styles: a pack's natural size is its box and its place is the box's position, so
 * that the elements of different sets fit the same layout. A set's layout preset puts every
 * element in its box at scale 1. The side blocks (the strain graph, the leaderboard and the keys)
 * are at the frame's edges, as narrow as the playfield's circles allow: a hit circle on the
 * playfield's edge reaches past it by its radius, at CS 4 about 82 px, so the circles cover
 * x 302–1618, and the left column ends at x 304 and the keys start at x 1620. Their packs
 * fill their box (`FILL_TYPES`) at their natural height, so that the width alone is what the
 * edge takes. Every box lies outside the playfield (x 384–1536, y 126–990 when the layout does
 * not move it) or clear of its circles: the top strip above it, a column either side of it, the
 * strip below it.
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
  strainGraph: { x: 0, y: 200, width: 304, height: 162 },
  leaderboard: { x: 0, y: 374, width: 304, height: 400 },
  keys: { x: 1620, y: 396, width: 280, height: 104 },
  combo: { x: 560, y: 1000, width: 240, height: 56 },
  hitError: { x: 816, y: 1000, width: 288, height: 56 },
  pp: { x: 1120, y: 1000, width: 240, height: 56 },
} as const satisfies Record<string, SetBox>;

export type SetElementType = keyof typeof SET_BOXES;

/** The twelve element types, in the order of `SET_BOXES`. */
export const SET_ELEMENT_TYPES = Object.keys(SET_BOXES) as readonly SetElementType[];

/**
 * The elements whose packs fill their box (`box.resize: 'fill'`): drawn at the scale their box's
 * height gives them (the box's height over the natural one), their columns laid out across the
 * box's width at that scale (`fit.ts`). A clip of one of them can be as wide as its place
 * allows without its text growing or shrinking, and one stored at the old 7/8 scale looks as it
 * did.
 */
export const FILL_TYPES = [
  'strainGraph',
  'leaderboard',
  'keys',
] as const satisfies readonly SetElementType[];

/** Whether the pack of `type` fills its box. */
export function fillsBox(type: SetElementType): boolean {
  return (FILL_TYPES as readonly SetElementType[]).includes(type);
}

/** What a pack of the set needs as its `box` and `place`. */
export function boxAndPlace(type: SetElementType): {
  readonly box: { readonly width: number; readonly height: number; readonly resize?: 'fill' };
  readonly place: { readonly x: number; readonly y: number };
} {
  const { x, y, width, height } = SET_BOXES[type];
  return {
    box: fillsBox(type) ? { width, height, resize: 'fill' } : { width, height },
    place: { x, y },
  };
}
