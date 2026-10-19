/** Auto's frames for a beatmap, with the cursor and key styles the user chose. */

import { framesFromInputs, generateAutoInputs } from '@ord/core';
import type {
  AutoCursorOptions,
  AutoCursorStyle,
  AutoKeyStyle,
  GameFrame,
  ProcessedBeatmap,
} from '@ord/core';

export interface AutoChoice {
  readonly autoCursorStyle: AutoCursorStyle;
  /** How the natural cursor uses its keys (the other styles ignore it). */
  readonly autoKeys: AutoKeyStyle;
}

export function autoFrames(beatmap: ProcessedBeatmap, choice: AutoChoice): GameFrame[] {
  const cursor: AutoCursorOptions = { style: choice.autoCursorStyle, keys: choice.autoKeys };
  return framesFromInputs(generateAutoInputs(beatmap, { cursor }));
}
