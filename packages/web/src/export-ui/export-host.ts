/**
 * What the export dialog needs of the studio's project: its In and Out marks and length, which of
 * the files a job reads the library lacks, and replacing one of them.
 */

import { findOfflineMedia } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import { hasAsset } from '../assets/asset-catalogue.ts';
import { libraryFileChooser } from '../studio/asset-chooser.ts';
import type { StudioState } from '../studio/studio-state.ts';
import { showToast } from '../ui/toast.ts';
import type { ExportDialogHost } from './export-dialog.ts';
import { replaceMissingFile } from './replace-missing.ts';

/**
 * The dialog's host for `state`'s project; `makeJob` makes the job from the project as it is
 * now (after a file was replaced).
 */
export function exportDialogHost(state: StudioState, makeJob: () => ExportJob): ExportDialogHost {
  const files = libraryFileChooser((message, kind) => showToast(message, kind));
  return {
    marks: { ...state.committed.inOut, end: timelineEnd(state.committed.timeline) },
    missing: (job) => findOfflineMedia(job, hasAsset),
    replace: (sha256) => replaceMissingFile(state, files, sha256, makeJob),
  };
}
