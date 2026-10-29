/**
 * Reading export jobs of any version, and the version 1 view the renderer reads.
 *
 * A version 1 job becomes the version 2 job that draws the same video: its element switches
 * and boxes become the built-in elements of the layout (`layoutFromLegacy`), its scene style
 * becomes the classic theme with its accent and the built-in scene styles of its alignment (the
 * failure card of its failure style), and its program becomes the time line
 * (`timelineFromProgram`).
 *
 * Until the renderer draws layouts and time lines itself, it reads a job through
 * {@link exportJobView}: the version 1 job it stands for. The view keeps what version 1 can
 * hold; the rest (elements the user added, other styles and their options, rotation, opacity,
 * scenes other than the gameplay, edited scene templates, the theme but its accent, element
 * spans) is carried by the job but not drawn yet.
 */

import { copyData, isPlainObject } from '../field-checks.ts';
import { layoutFromLegacy, legacyFromLayout } from '../layout/legacy-elements.ts';
import { builtinSceneLook } from '../scenes/scene-styles.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { EXPORT_JOB_VERSION } from './job.ts';
import type { ExportJob, ExportLook } from './job.ts';
import { EXPORT_JOB_V1_VERSION, resolvedLook } from './job-v1.ts';
import type { ExportJobV1, ExportJobView } from './job-v1.ts';
import { programFromTimeline, timelineFromProgram } from './timeline.ts';
import { checkExportJob } from './validate.ts';
import { checkExportJobV1 } from './validate-v1.ts';

/** The scene style of the intro cards laid out to the left; centred otherwise. */
const LEFT_PLAYER_CARD = 'builtin:playerCard.left';

function themeWithAccent(accent: string): ComponentTheme {
  return copyData({ ...CLASSIC_THEME, accent }) as ComponentTheme;
}

/** The version 2 job a valid version 1 job stands for (it passes `checkExportJob`). */
export function migrateExportJob(job: ExportJobV1): ExportJob {
  const look = resolvedLook(job.look);
  const left = look.scenes.align === 'left';
  const scenes: ExportLook['scenes'] = {
    playerCard: builtinSceneLook(
      'playerCard',
      left ? LEFT_PLAYER_CARD : 'builtin:playerCard.centred',
    ),
    beatmapCard: builtinSceneLook(
      'beatmapCard',
      left ? 'builtin:beatmapCard.left' : 'builtin:beatmapCard.centred',
    ),
    results: builtinSceneLook('results', 'builtin:results.classic'),
    failCard: builtinSceneLook(
      'failCard',
      job.program.failure.style === 'classic'
        ? 'builtin:failCard.failed'
        : 'builtin:failCard.partial',
    ),
  };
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
      theme: themeWithAccent(look.scenes.accent),
      scenes,
      assets: [],
    },
    timeline: timelineFromProgram(job.program),
    video: copyData(job.video),
    audio: { ...job.audio },
    output: { ...job.output },
  };
}

/**
 * The version 1 job `job` draws as (see the module's notes): what the renderer reads, every
 * switch of the look given. The intro cards are laid out to the left when the player card's
 * style is the left one.
 */
export function exportJobView(job: ExportJob): ExportJobView {
  const { gameplay } = job.look;
  return {
    version: EXPORT_JOB_V1_VERSION,
    source: copyData(job.source),
    look: {
      skinId: job.look.skinId,
      ...gameplay,
      elements: legacyFromLayout(job.look.layout),
      scenes: {
        accent: job.look.theme.accent,
        align: job.look.scenes.playerCard.styleId === LEFT_PLAYER_CARD ? 'left' : 'center',
      },
    },
    program: programFromTimeline(job.timeline),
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
