/**
 * Reading an export job: only a job of the current version is read. A job of another version
 * (a job file or a queue written by another version of the application) is refused, not
 * converted.
 */

import { withClipSkins } from '../edit/clip-skins.ts';
import { isPlainObject } from '../field-checks.ts';
import { jobStyles } from './job-packs.ts';
import { EXPORT_JOB_VERSION } from './job.ts';
import type { ExportJob } from './job.ts';
import { checkExportJob } from './validate.ts';

/**
 * The longest a job may be as JSON, in characters: a job with the website's full lists of
 * scores and a time line of thousands of clips is under a few MB.
 */
const MAX_EXPORT_JOB_LENGTH = 8 * 1024 * 1024;

/**
 * `value` as a job: a valid job of the current version. Otherwise what is wrong with it, as
 * `checkExportJob` says; for a job of another version, that it was made by another version (and
 * for one of an earlier version, that it is to be made again).
 */
export function parseExportJob(value: unknown): { job: ExportJob } | { error: string } {
  if (
    isPlainObject(value) &&
    typeof value.version === 'number' &&
    Number.isInteger(value.version) &&
    value.version !== EXPORT_JOB_VERSION
  ) {
    return {
      error: `This job was made by another version of osu-replay-director (format ${value.version}); this version reads format ${EXPORT_JOB_VERSION}.${
        value.version < EXPORT_JOB_VERSION ? ' Make the job again with this version.' : ''
      }`,
    };
  }
  const problem = checkExportJob(value);
  if (problem !== null) return { error: problem };
  // Every list and text of a valid job is bounded, but their product is large: the whole is
  // bounded too. Measured once valid, a tree of plain values.
  if (JSON.stringify(value).length > MAX_EXPORT_JOB_LENGTH) {
    return { error: `job must be at most ${MAX_EXPORT_JOB_LENGTH / 1024 / 1024} MB as JSON` };
  }
  // A job made before the clips kept a skin of their own draws and plays as it was made: the
  // failure effects, game sound clips and skin elements take the skin of the first playfield clip.
  const job = value as ExportJob;
  const timeline = withClipSkins(job.timeline, jobStyles(job.look.stylePacks));
  return { job: timeline === job.timeline ? job : { ...job, timeline } };
}
