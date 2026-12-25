/**
 * How a scene's card moves as a whole: its own entrance and exit, a pure function of the scene
 * time so that a scene looks the same however it is played, sought or exported.
 *
 * One of four scene timing modules: this one is the motion itself. In `core`,
 * `style-packs/scene-timing.ts` resolves a pack's timing and clock and `style-packs/scene-style-timing.ts`
 * looks it up by style id; `drawn-timing.ts` here applies it to the style drawn now.
 */

import { clampUnit } from '@ord/core';

/** Cubic ease-out. */
export function easeOut(u: number): number {
  return 1 - (1 - u) ** 3;
}

/**
 * The whole card at `sceneTime`: it fades in and grows from 96 % over `inMs`, and fades out over
 * the last `outMs`, growing very slightly as it goes unless it `stays` where it is.
 */
export function cardLook(
  card: { readonly inMs: number; readonly outMs: number; readonly stays?: boolean },
  sceneTime: number,
  duration: number,
): { alpha: number; scale: number } {
  const entrance = card.inMs > 0 ? easeOut(clampUnit(sceneTime / card.inMs)) : 1;
  const exit = card.outMs > 0 ? clampUnit((duration - sceneTime) / card.outMs) : 1;
  return {
    alpha: Math.min(entrance, exit),
    scale: (0.96 + 0.04 * entrance) * (card.stays === true ? 1 : 1 + 0.015 * (1 - exit)),
  };
}
