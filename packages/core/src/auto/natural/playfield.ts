/** The playfield's bounds for the natural cursor. */

import { clamp } from '../../math.ts';
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from '../../objects/playfield.ts';
import type { Vec } from './types.ts';

export { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH };

/** `p` pulled onto the playfield (the nearest point on it). */
export function inPlayfield(p: Vec): Vec {
  return [clamp(p[0], 0, PLAYFIELD_WIDTH), clamp(p[1], 0, PLAYFIELD_HEIGHT)];
}
