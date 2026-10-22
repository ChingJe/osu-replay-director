/**
 * The export job of what the player shows: the playback's source (the replay, or Auto with its
 * mods and cursor), the player's look (skin, background dim, cursor size, hidden 300s, the
 * widgets' placement), its music and effects volumes, the segments the user kept, and the export
 * defaults (`Prefs.export`) as the export dialog left them. The dialog shows the result's file
 * name (`formatFileName`) and length (`buildProgram`) before it is queued.
 */

import type { ExportJob, ExportSource, Segment } from '@ord/core';
import type { Prefs } from '../prefs.ts';

export interface ExportJobInput {
  source: ExportSource;
  prefs: Prefs;
  segments: readonly Segment[];
  /** Placement of the HUD elements and widgets as the player has them (by element id). */
  elements: ExportJob['look']['elements'];
}

/** The job; it always passes `checkExportJob`. */
export function buildExportJob(input: ExportJobInput): ExportJob {
  void input;
  throw new Error('not implemented');
}
