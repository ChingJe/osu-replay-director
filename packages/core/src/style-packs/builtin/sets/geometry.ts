/**
 * The boxes of the thirteen elements of a set in the 1920 by 1080 reference frame. There are two
 * lists. `SET_BOXES` holds each pack's natural box: its size, which a clip that has no box of its
 * own (and one stored at it) is drawn in, and its place. `LAYOUT_BOXES` holds the boxes the
 * built-in layout presets put the elements in; they are the natural ones but for the three side
 * blocks (the strain graph, the leaderboard and the keys), which are wider, and the leaderboard
 * is taller, so that the two sides match and the rows are about 50 px apart at 1080p.
 *
 * The side blocks are at the frame's edges: the left column ends at x 316 and the keys start at
 * x 1604 (their natural boxes end at 304 and start at 1620). Their packs fill their box
 * (`FILL_TYPES`) at the scale its height gives them, so that the width alone is what the edge
 * takes. Every box of both lists lies outside the playfield (x 384–1536, y 126–990 when the
 * layout does not move it): the top strip above it, a column either side of it, the strip below
 * it. A hit circle on the playfield's edge reaches past it by its radius (about 82 px at CS 4,
 * 52 px at CS 7), so the circles of CS 5.4 and below can pass under the side blocks.
 */

export interface SetBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The elements of a set, by type: each one's natural box, the size its pack is drawn in and the
 * place it has when a clip gives it no box. This is the one list of the elements of a set: its
 * order is the order of a set's packs and, for the elements a layout preset places, of the preset.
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
  mods: { x: 1604, y: 206, width: 296, height: 40 },
} as const satisfies Record<string, SetBox>;

export type SetElementType = keyof typeof SET_BOXES;

/**
 * The boxes of the built-in layout presets of the looks (and of the elements a user adds to
 * one: `mods` has a box here though no preset places it): the natural ones, but the left column
 * (the strain graph and the leaderboard) is 316 wide, the leaderboard 424 high (1.06 times its
 * natural height, so that its rows are about 50 px apart) and the keys start at x 1604, so that
 * the sides are the same width. A pack of a side block keeps its text at the scale its box's
 * height gives it and spreads its columns over the width.
 */
export const LAYOUT_BOXES = {
  ...SET_BOXES,
  strainGraph: { x: 0, y: 200, width: 316, height: 162 },
  leaderboard: { x: 0, y: 374, width: 316, height: 424 },
  keys: { x: 1604, y: 396, width: 296, height: 104 },
} as const satisfies Record<SetElementType, SetBox>;

/** The strain graph's natural height, the height its packs draw at (see `fit.ts`). */
export const STRAIN_GRAPH_HEIGHT = SET_BOXES.strainGraph.height;

/** The element types of a set, in the order of `SET_BOXES`. */
export const SET_ELEMENT_TYPES = Object.keys(SET_BOXES) as readonly SetElementType[];

/**
 * The elements of a set that its layout preset does not place: a layout preset is stored as it
 * is, so what a preset leaves out the user adds from the library when it is wanted.
 */
const NOT_IN_PRESETS: readonly SetElementType[] = ['mods'];

/** The element types the layout preset of a set places, in the order of `SET_BOXES`. */
export const PRESET_ELEMENT_TYPES: readonly SetElementType[] = SET_ELEMENT_TYPES.filter(
  (type) => !NOT_IN_PRESETS.includes(type),
);

/**
 * The elements whose packs fill their box (`box.resize: 'fill'`): drawn at the scale their box's
 * height gives them (the box's height over the natural one), their columns laid out across the
 * box's width at that scale (`fit.ts`). A clip of one of them can be as wide as its place
 * allows without its text growing or shrinking, and one stored at the old 7/8 scale looks as it
 * did.
 */
const FILL_TYPES = [
  'strainGraph',
  'leaderboard',
  'keys',
  'mods',
] as const satisfies readonly SetElementType[];

/** Whether the pack of `type` fills its box. */
function fillsBox(type: SetElementType): boolean {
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
