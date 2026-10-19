/** A whole slider's result from its points, as stable (and lazer's Classic mod) give it. */

import { isHit } from './results.ts';
import type { BaseResult } from './results.ts';
import type { SliderJudgementState } from './types.ts';

/**
 * Result of a finished slider from the number of scoring points hit (its
 * head included): 300 for all, 100 for at least half, 50 for any, or a
 * miss.
 */
export function sliderResult(hitCount: number, totalCount: number): BaseResult {
  if (hitCount >= totalCount) return 300;
  if (hitCount === 0) return 0;
  return hitCount * 2 >= totalCount ? 100 : 50;
}

/** `sliderResult` of a finished slider's points (head included). */
export function sliderPointsResult(state: SliderJudgementState): BaseResult {
  let hitCount = 0;
  for (const result of state.results) if (result !== null && isHit(result)) hitCount++;
  return sliderResult(hitCount, state.results.length);
}
