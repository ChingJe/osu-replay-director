/** Auto's frames for a beatmap, with the cursor the user chose. */

import { framesFromInputs, generateAutoInputs } from '@ord/core';
import type { GameFrame, NormalizedAutoCursor, ProcessedBeatmap } from '@ord/core';

export function autoFrames(beatmap: ProcessedBeatmap, cursor: NormalizedAutoCursor): GameFrame[] {
  return framesFromInputs(generateAutoInputs(beatmap, { cursor }));
}
