/**
 * The export job of what the player shows: the playback's source (the replay, or Auto with its
 * mods and cursor), the player's look (skin, background dim, cursor size, hidden 300s, whether
 * the beatmap's hit sounds and colours are ignored, the HUD as shown), its music and effects
 * volumes, the segments the user kept and the HUD across their cuts, and the export defaults
 * (`Prefs.export`) as the export dialog left them. The dialog shows the result's file name
 * (`formatFileName`) and length (`buildProgram`) before it is queued.
 *
 * The player's settings have the shape of a version 1 job (a layout of switches and boxes, the
 * segments); the job is that, migrated to the current format, until the studio edits layouts
 * and time lines itself.
 */

import { EXPORT_JOB_V1_VERSION, migrateExportJob } from '@ord/core';
import type { ExportJob, ExportJobV1, ExportSource, HudContinuity, Segment } from '@ord/core';
import type { Prefs } from '../prefs.ts';
import { HUD_ELEMENT_IDS } from '../render/hud/element.ts';

export interface ExportJobInput {
  source: ExportSource;
  prefs: Prefs;
  segments: readonly Segment[];
  /** The HUD across cuts as the segments mode has it; the export defaults' when absent. */
  hudContinuity?: HudContinuity;
  /** Placement of the HUD elements and widgets as the player has them (by element id). */
  elements: ExportJobV1['look']['elements'];
}

/** The job; it always passes `checkExportJob`. */
export function buildExportJob(input: ExportJobInput): ExportJob {
  const { prefs } = input;
  const defaults = prefs.export;
  // A copy: the job travels and is kept, and must not share objects with the prefs.
  const job: ExportJobV1 = structuredClone({
    version: EXPORT_JOB_V1_VERSION,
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
    program: {
      ...defaults.program,
      hudContinuity: input.hudContinuity ?? defaults.program.hudContinuity,
      segments: [...input.segments],
    },
    video: defaults.video,
    audio: { music: prefs.volume.music, effects: prefs.volume.effects, ...defaults.audio },
    output: defaults.output,
  });
  return migrateExportJob(job);
}

/**
 * The placement of the HUD elements as the player shows them: the default placements, or every
 * element and widget hidden while the player hides the HUD (H), so the video shows what the
 * preview does.
 */
export function playerElements(hudHidden: boolean): ExportJobV1['look']['elements'] {
  if (!hudHidden) return {};
  return Object.fromEntries(HUD_ELEMENT_IDS.map((id) => [id, { visible: false }]));
}
