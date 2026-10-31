/**
 * Reading export jobs of any version.
 *
 * A version 4 job becomes the current job without the website's data (`ExportJob.online` null):
 * the video asks the website when it is made, as version 4 did, and draws its players with their
 * initials. (Version 4 fetched the scenes' picture of the player when the video was made, which
 * a video made later or offline could not rely on.)
 *
 * A version 3 job becomes the current job with its Auto play undated (`playedAt` null: its
 * `{date}` is empty, as it was) and the date of its play written in the zone of the computer that
 * makes the video (`utcOffset` null), as it was. A version 2 job becomes the version 3 job that uses the
 * beatmap's skin elements, as every video did before the switch to ignore them
 * (`GameplayLook.ignoreBeatmapSkin`) existed, and then the current one.
 *
 * A version 1 job becomes the current job of the same settings: its element switches and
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

/** The version of the format before `GameplayLook.ignoreBeatmapSkin`. */
const EXPORT_JOB_V2_VERSION = 2;
/** The version of the format before the date of an Auto play. */
const EXPORT_JOB_V3_VERSION = 3;
/** The version of the format before the profile pictures. */
const EXPORT_JOB_V4_VERSION = 4;

/**
 * The current job a valid version 1 job stands for (it passes `checkExportJob`). Entry points
 * read jobs with `parseExportJob`, which migrates.
 */
export function migrateExportJob(job: ExportJobV1): ExportJob {
  const look = resolvedLook(job.look);
  const source = copyData(job.source);
  return {
    version: EXPORT_JOB_VERSION,
    source:
      source.kind === 'auto'
        ? { ...source, playedAt: null, utcOffset: null }
        : { ...source, utcOffset: null },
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
        ignoreBeatmapSkin: false,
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
    online: null,
  };
}

/** A migration step's result: the job of the next version (unchecked), or what is wrong. */
type Migrated = { job: Record<string, unknown> } | { error: string };

/**
 * A version 2 job as version 3, unchecked: the same fields, with the beatmap's skin elements
 * used. Fields that are not what version 2 had are left for the check to report, but for
 * `ignoreBeatmapSkin`, which version 2 did not have.
 */
function fromVersion2(job: Record<string, unknown>): Migrated {
  const look = job.look;
  if (!isPlainObject(look) || !isPlainObject(look.gameplay)) {
    return { job: { ...job, version: EXPORT_JOB_V3_VERSION } };
  }
  if (Object.hasOwn(look.gameplay, 'ignoreBeatmapSkin')) {
    return { error: 'look.gameplay.ignoreBeatmapSkin is not a field of a version 2 job' };
  }
  const gameplay = { ...look.gameplay, ignoreBeatmapSkin: false };
  return { job: { ...job, version: EXPORT_JOB_V3_VERSION, look: { ...look, gameplay } } };
}

/**
 * A version 3 job as version 4, unchecked: the same fields, an Auto play undated (its `{date}`
 * stays empty, as it was), the date written in the zone of the computer that makes the video (as
 * it was). As {@link fromVersion2}, but for `playedAt` and `utcOffset`. `version` is the version
 * the job was written in, which a field it should not have is reported against (a version 2 job
 * comes here after {@link fromVersion2}).
 */
function fromVersion3(job: Record<string, unknown>, version: number): Migrated {
  const source = job.source;
  if (!isPlainObject(source)) return { job: { ...job, version: EXPORT_JOB_V4_VERSION } };
  const added = source.kind === 'auto' ? ['playedAt', 'utcOffset'] : ['utcOffset'];
  const extra = added.find((key) => Object.hasOwn(source, key));
  if (extra !== undefined) {
    return { error: `source.${extra} is not a field of a version ${version} job` };
  }
  const dated = Object.fromEntries(added.map((key) => [key, null]));
  return { job: { ...job, version: EXPORT_JOB_V4_VERSION, source: { ...source, ...dated } } };
}

/**
 * A version 4 job as the current version, unchecked: the same fields, and the website asked when
 * the video is made (`online` null). As {@link fromVersion3}, but for `online`.
 */
function fromVersion4(job: Record<string, unknown>, version: number): Migrated {
  if (Object.hasOwn(job, 'online')) {
    return { error: `online is not a field of a version ${version} job` };
  }
  return { job: { ...job, version: EXPORT_JOB_VERSION, online: null } };
}

/** `migrated`, when it is a job, as the next version by `step`; else what was wrong with it. */
function then(migrated: Migrated, step: (job: Record<string, unknown>) => Migrated): Migrated {
  return 'error' in migrated ? migrated : step(migrated.job);
}

/** `migrated` checked as a job of the current version. */
function checked(migrated: Migrated): { job: ExportJob } | { error: string } {
  if ('error' in migrated) return migrated;
  const problem = checkExportJob(migrated.job);
  return problem === null ? { job: migrated.job as unknown as ExportJob } : { error: problem };
}

/**
 * `value` as a job of the current version: a valid job of an earlier version migrated, or a
 * valid current one as it is. Otherwise what is wrong with it, as `checkExportJob` says (for a
 * version 1 job, as `checkExportJobV1` does).
 */
export function parseExportJob(value: unknown): { job: ExportJob } | { error: string } {
  const parsed = parseAnyVersion(value);
  // Every list and text of a valid job is bounded, but their product is large (scores of the
  // website's data times their mods times the settings): the whole is bounded too. Measured once
  // valid, a tree of plain values.
  if ('job' in parsed && JSON.stringify(parsed.job).length > MAX_EXPORT_JOB_LENGTH) {
    return { error: `job must be at most ${MAX_EXPORT_JOB_LENGTH / 1024 / 1024} MB as JSON` };
  }
  return parsed;
}

/**
 * The longest a job may be as JSON, in characters: a job with the website's full lists of
 * scores is under 1 MB.
 */
const MAX_EXPORT_JOB_LENGTH = 8 * 1024 * 1024;

function parseAnyVersion(value: unknown): { job: ExportJob } | { error: string } {
  if (isPlainObject(value) && value.version === EXPORT_JOB_V2_VERSION) {
    const version = EXPORT_JOB_V2_VERSION;
    const v3 = fromVersion2(value);
    const v4 = then(v3, (job) => fromVersion3(job, version));
    return checked(then(v4, (job) => fromVersion4(job, version)));
  }
  if (isPlainObject(value) && value.version === EXPORT_JOB_V3_VERSION) {
    const version = EXPORT_JOB_V3_VERSION;
    const v4 = fromVersion3(value, version);
    return checked(then(v4, (job) => fromVersion4(job, version)));
  }
  if (isPlainObject(value) && value.version === EXPORT_JOB_V4_VERSION) {
    return checked(fromVersion4(value, EXPORT_JOB_V4_VERSION));
  }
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
