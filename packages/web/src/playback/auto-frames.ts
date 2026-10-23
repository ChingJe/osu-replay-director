/** Auto's frames for a beatmap, with the cursor the user chose. */

import { framesFromInputs, generateAutoInputs } from '@ord/core';
import type { AppliedMod, GameFrame, NormalizedAutoCursor, ProcessedBeatmap } from '@ord/core';

/**
 * `beatmap` is processed for `mods` (`processBeatmap(parsed, { mods })`); the mods also give
 * the speed the natural cursor's human timings are worked out for.
 */
export function autoFrames(
  beatmap: ProcessedBeatmap,
  cursor: NormalizedAutoCursor,
  mods: readonly AppliedMod[] = [],
): GameFrame[] {
  return framesFromInputs(generateAutoInputs(beatmap, { cursor, mods }));
}
