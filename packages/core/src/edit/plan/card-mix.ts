/**
 * What a transition at a join with a card does to the two sides over its window (`cardMix`),
 * shared by the frame plan's layers and the HUD blend so that the two never disagree.
 */

import type { Join } from '../transition.ts';
import { ease, fadeBlack, fraction } from './window-math.ts';

export interface CardMix {
  /**
   * How much of each side shows, 0 to 1: the factor on the opacity of a side's picture and of
   * what follows it (the HUD of the play, the elements on a card). A crossfade dissolves one into
   * the other (`1 − e` and `e`, `e` the eased progress); a fade shows the left side only over the
   * first half and the right one only over the second, each through black.
   */
  left: number;
  right: number;
  /** The black over the picture of a fade, 0 to 1; 0 for a crossfade. */
  black: number;
  /** Whether a side is drawn at all (a fade draws one side at a time). */
  leftDrawn: boolean;
  rightDrawn: boolean;
}

/**
 * The mix at video time `t` of the window of `join` (a card join with a length); `t` outside the
 * window is held at its first or last instant.
 */
export function cardMix(join: Readonly<Join>, t: number): CardMix {
  const u = fraction(t - join.start, join.duration);
  if (join.kind === 'fade') {
    const black = fadeBlack(u);
    const first = u < 0.5;
    return {
      left: first ? 1 - black : 0,
      right: first ? 0 : 1 - black,
      black,
      leftDrawn: first,
      rightDrawn: !first,
    };
  }
  const e = ease(u);
  return { left: 1 - e, right: e, black: 0, leftDrawn: true, rightDrawn: true };
}
