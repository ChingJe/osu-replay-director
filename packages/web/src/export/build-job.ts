/**
 * The export job of what the player shows: the playback's source (the replay, or Auto with its
 * mods and cursor), the player's look (skin, background dim, cursor size, hidden 300s, whether
 * the beatmap's hit sounds and colours are ignored, the widgets' placement), its music and effects volumes, the segments the user kept, and the export
 * defaults (`Prefs.export`) as the export dialog left them. The dialog shows the result's file
 * name (`formatFileName`) and length (`buildProgram`) before it is queued.
 */

import { EXPORT_JOB_VERSION } from '@ord/core';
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
  const { prefs } = input;
  const defaults = prefs.export;
  // A copy: the job travels and is kept, and must not share objects with the prefs.
  return structuredClone({
    version: EXPORT_JOB_VERSION,
    source: input.source,
    look: {
      skinId: prefs.skinId,
      backgroundDim: prefs.playback.backgroundDim / 100,
      cursorSize: prefs.playback.cursorSize,
      automaticCursorSize: prefs.playback.automaticCursorSize,
      hideHit300: !prefs.showHit300,
      skipIntro: prefs.playback.skipIntro,
      ignoreBeatmapHitsounds: prefs.playback.ignoreBeatmapHitsounds,
      ignoreBeatmapColours: prefs.playback.ignoreBeatmapColours,
      elements: input.elements,
      scenes: defaults.scenes,
    },
    program: { ...defaults.program, segments: [...input.segments] },
    video: defaults.video,
    audio: { music: prefs.volume.music, effects: prefs.volume.effects, ...defaults.audio },
    output: defaults.output,
  });
}
