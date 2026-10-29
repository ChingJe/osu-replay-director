/**
 * The export job of what the player shows: the playback's source (the replay, or Auto with its
 * mods and cursor), the player's look (skin, background dim, cursor size, hidden 300s, whether
 * the beatmap's hit sounds and colours are ignored), the layout as shown and the theme the
 * preview draws with (`video-look.ts`), its music and effects volumes, the segments the user
 * kept and the HUD across their cuts, and the export defaults (`Prefs.export`) as the export
 * dialog left them. The dialog shows the result's file name (`formatFileName`) and length
 * (`buildProgram`) before it is queued.
 */

import { EXPORT_JOB_VERSION, builtinSceneLooks, timelineFromProgram } from '@ord/core';
import type { ExportJob, ExportSource, HudContinuity, Segment, VideoLayout } from '@ord/core';
import { playerVideoLook } from '../playback/video-look.ts';
import type { Prefs } from '../prefs.ts';

export interface ExportJobInput {
  source: ExportSource;
  prefs: Prefs;
  segments: readonly Segment[];
  /** The HUD across cuts as the segments mode has it; the export defaults' when absent. */
  hudContinuity?: HudContinuity;
  /** The layout as the player shows it (`playerLayout`). */
  layout: VideoLayout;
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
      gameplay: {
        backgroundDim: prefs.playback.backgroundDim / 100,
        cursorSize: prefs.playback.cursorSize,
        automaticCursorSize: prefs.playback.automaticCursorSize,
        hideHit300: !prefs.showHit300,
        skipIntro: prefs.playback.skipIntro,
        ignoreBeatmapHitsounds: prefs.playback.ignoreBeatmapHitsounds,
        ignoreBeatmapColours: prefs.playback.ignoreBeatmapColours,
      },
      layout: input.layout,
      theme: playerVideoLook(prefs).theme,
      scenes: builtinSceneLooks(defaults.scenes, defaults.program.failure.style),
      assets: [],
    },
    timeline: timelineFromProgram({
      ...defaults.program,
      hudContinuity: input.hudContinuity ?? defaults.program.hudContinuity,
      segments: [...input.segments],
    }),
    video: defaults.video,
    audio: { music: prefs.volume.music, effects: prefs.volume.effects, ...defaults.audio },
    output: defaults.output,
  });
}
