/**
 * Reading an export job: only a job of the current version is read. A job of another version
 * (a job file or a queue written by another version of the application) is refused, not
 * converted.
 */

import { isPlainObject } from '../field-checks.ts';
import { checkEditExportJob } from './check-edit-job.ts';
import { EDIT_EXPORT_JOB_VERSION } from './edit-job.ts';
import type { EditExportJob } from './edit-job.ts';

/**
 * The longest a job may be as JSON, in characters: a job with the website's full lists of
 * scores and a time line of thousands of clips is under a few MB.
 */
const MAX_EXPORT_JOB_LENGTH = 8 * 1024 * 1024;

/**
 * `value` as a job: a valid job of the current version as it is. Otherwise what is wrong with it,
 * as `checkEditExportJob` says; for a job of another version, that it was made by another version.
 */
export function parseEditExportJob(value: unknown): { job: EditExportJob } | { error: string } {
  if (
    isPlainObject(value) &&
    typeof value.version === 'number' &&
    Number.isInteger(value.version) &&
    value.version !== EDIT_EXPORT_JOB_VERSION
  ) {
    return {
      error: `This job was made by another version of osu-replay-director (format ${value.version}); this version reads format ${EDIT_EXPORT_JOB_VERSION}.`,
    };
  }
  const problem = checkEditExportJob(value);
  if (problem !== null) return { error: problem };
  // Every list and text of a valid job is bounded, but their product is large: the whole is
  // bounded too. Measured once valid, a tree of plain values.
  if (JSON.stringify(value).length > MAX_EXPORT_JOB_LENGTH) {
    return { error: `job must be at most ${MAX_EXPORT_JOB_LENGTH / 1024 / 1024} MB as JSON` };
  }
  return { job: value as EditExportJob };
}
