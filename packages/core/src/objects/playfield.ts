/** The osu! playfield: 512 by 384 osu! pixels, with the origin at its top left. */

import type { Vec2 } from '../types.ts';

export const PLAYFIELD_WIDTH = 512;
export const PLAYFIELD_HEIGHT = 384;
/** The playfield's centre (where spinners are). */
export const PLAYFIELD_CENTRE: Readonly<Vec2> = Object.freeze({
  x: PLAYFIELD_WIDTH / 2,
  y: PLAYFIELD_HEIGHT / 2,
});
