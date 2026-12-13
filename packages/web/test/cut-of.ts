/**
 * What a node of a style pack is cut with, for tests: the sprite of a smooth cut (the filter of
 * its effect, see `smooth-cut.ts`), the stencil of a hard one (its `mask`), or null.
 */
import type { Container } from 'pixi.js';
import { SmoothCutEffect } from '../src/render/pack/smooth-cut.ts';

export function cutOf(target: Container): Container | null {
  const smooth = target.effects?.find((effect) => effect instanceof SmoothCutEffect);
  if (smooth instanceof SmoothCutEffect) return smooth.filter.sprite;
  return (target.mask as Container | null | undefined) ?? null;
}

/**
 * Takes a smooth cut off `target`, to cut it otherwise; the sprite stays. The layer that cut it is
 * not to cut it again (it takes the cut to be still on).
 */
export function liftSmoothCut(target: Container): void {
  for (const effect of target.effects?.slice() ?? []) {
    if (effect instanceof SmoothCutEffect) target.removeEffect(effect);
  }
}
