/**
 * Reading export jobs of any version.
 *
 * A version 1 job becomes the version 2 job of the same settings: its element switches and
 * boxes become the built-in elements of the layout (`layoutFromLegacy`), its scene style becomes
 * the classic theme with its accent and the built-in scene styles of its alignment (the failure
 * card of its failure style), and its program becomes the time line (`timelineFromProgram`).
 *
 * The video is the same but where version 2 draws more of the settings: the application's
 * widgets take the job's accent (version 1 drew them in the classic accent whatever the scenes'
 * was), and a widget given a box of another size than its own is scaled to the box (version 1
 * drew it at its own size from the box's corner).
 */

import { copyData, isPlainObject } from '../field-checks.ts';
import { layoutFromLegacy } from '../layout/legacy-elements.ts';
import { builtinSceneLooks } from '../scenes/scene-styles.ts';
import { classicThemeWithAccent } from '../theme/theme.ts';
import { EXPORT_JOB_VERSION } from './job.ts';
import type { ExportJob } from './job.ts';
import { EXPORT_JOB_V1_VERSION, resolvedLook } from './job-v1.ts';
import type { ExportJobV1 } from './job-v1.ts';
import { timelineFromProgram } from './timeline.ts';
import { checkExportJob } from './validate.ts';
import { checkExportJobV1 } from './validate-v1.ts';

/**
 * The version 2 job a valid version 1 job stands for (it passes `checkExportJob`). Entry points
 * read jobs with `parseExportJob`, which migrates.
 */
export function migrateExportJob(job: ExportJobV1): ExportJob {
  const look = resolvedLook(job.look);
  return {
    version: EXPORT_JOB_VERSION,
    source: copyData(job.source),
    look: {
      skinId: look.skinId,
      gameplay: {
        backgroundDim: look.backgroundDim,
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
        hideHit300: look.hideHit300,
        skipIntro: look.skipIntro,
        ignoreBeatmapHitsounds: look.ignoreBeatmapHitsounds,
        ignoreBeatmapColours: look.ignoreBeatmapColours,
      },
      layout: layoutFromLegacy(look.elements),
      theme: classicThemeWithAccent(look.scenes.accent),
      scenes: builtinSceneLooks(look.scenes, job.program.failure.style),
      assets: [],
    },
    timeline: timelineFromProgram(job.program),
    video: copyData(job.video),
    audio: { ...job.audio },
    output: { ...job.output },
  };
}

/**
 * `value` as a job of the current version: a valid version 1 job migrated, or a valid current
 * one as it is. Otherwise what is wrong with it, as `checkExportJob` says (for a version 1 job,
 * as `checkExportJobV1` does).
 */
export function parseExportJob(value: unknown): { job: ExportJob } | { error: string } {
  if (isPlainObject(value) && value.version === EXPORT_JOB_V1_VERSION) {
    const problem = checkExportJobV1(value);
    if (problem !== null) return { error: problem };
    const job = migrateExportJob(value as unknown as ExportJobV1);
    // Valid by construction (the tests hold the migration to it); checked all the same, since
    // the job is then trusted as it is.
    const after = checkExportJob(job);
    return after === null ? { job } : { error: after };
  }
  const problem = checkExportJob(value);
  return problem === null ? { job: value as ExportJob } : { error: problem };
}
