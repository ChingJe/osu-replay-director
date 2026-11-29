/**
 * Reading an export job: only a job of the current version is read. A job of another version
 * (a job file or a queue written by another version of the application) is refused, not
 * converted.
 */

import { isPlainObject } from '../field-checks.ts';
import { EXPORT_JOB_VERSION } from './job.ts';
import { completeLegacyOptions } from './legacy-options.ts';
import type { ExportJob } from './job.ts';
import { checkExportJob } from './validate.ts';

/**
 * The longest a job may be as JSON, in characters: a job with the website's full lists of
 * scores and a time line of thousands of clips is under a few MB.
 */
const MAX_EXPORT_JOB_LENGTH = 8 * 1024 * 1024;

/**
 * `value` as a job: a valid job of the current version, with the options its styles gained since
 * it was written filled in (`completeLegacyOptions`). Otherwise what is wrong with it, as
 * `checkExportJob` says; for a job of another version, that it was made by another version.
 */
export function parseExportJob(given: unknown): { job: ExportJob } | { error: string } {
  const value = completeLegacyOptions(given);
  if (
    isPlainObject(value) &&
    typeof value.version === 'number' &&
    Number.isInteger(value.version) &&
    value.version !== EXPORT_JOB_VERSION
  ) {
    return {
      error: `This job was made by another version of osu-replay-director (format ${value.version}); this version reads format ${EXPORT_JOB_VERSION}.`,
    };
  }
  const problem = checkExportJob(value);
  if (problem !== null) return { error: problem };
  // Every list and text of a valid job is bounded, but their product is large: the whole is
  // bounded too. Measured once valid, a tree of plain values.
  if (JSON.stringify(value).length > MAX_EXPORT_JOB_LENGTH) {
    return { error: `job must be at most ${MAX_EXPORT_JOB_LENGTH / 1024 / 1024} MB as JSON` };
  }
  return { job: value as ExportJob };
}
