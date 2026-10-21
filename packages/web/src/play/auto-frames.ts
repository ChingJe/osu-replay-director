/** Auto's frames for a beatmap, with the cursor the user chose. */

import { framesFromInputs, generateAutoInputs } from '@ord/core';
import type {
  AutoCursorOptions,
  AutoCursorStyle,
  AutoKeyStyle,
  GameFrame,
  NaturalTuning,
  ProcessedBeatmap,
} from '@ord/core';

/** Auto's cursor as the user chose it. Only the natural style uses the keys, seed and tuning. */
export interface AutoChoice {
  readonly style: AutoCursorStyle;
  readonly keys: AutoKeyStyle;
  readonly seed: number;
  readonly tuning: NaturalTuning;
}

export function autoFrames(beatmap: ProcessedBeatmap, choice: AutoChoice): GameFrame[] {
  const cursor: AutoCursorOptions = choice;
  return framesFromInputs(generateAutoInputs(beatmap, { cursor }));
}
