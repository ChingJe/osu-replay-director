/** The settings every Auto style plays with, and where it writes its inputs. */

import type { ProcessedBeatmap } from '../objects/types.ts';
import type { Output } from './output.ts';

/** What a style plays with. */
export interface StyleContext {
  readonly beatmap: ProcessedBeatmap;
  readonly interval: number;
  readonly travel: boolean;
  readonly output: Output;
  /** Beatmap milliseconds per real millisecond (DT). */
  readonly clockRate: number;
}
