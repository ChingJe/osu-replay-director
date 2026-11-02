/**
 * What the export dialog needs of the studio's project: its In and Out marks and length, which of
 * the files a job reads the library lacks, and replacing one of them.
 */

import { findOfflineMedia } from '@ord/core';
import type { ExportJob, ExportOnline, ExportSource } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import { hasAsset, knownAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { buildExportJob } from '../export/build-job.ts';
import type { Prefs } from '../prefs.ts';
import { libraryFileChooser } from '../studio/asset-chooser.ts';
import type { StudioState } from '../studio/studio-state.ts';
import { showToast } from '../ui/toast.ts';
import type { ExportDialogHost } from './export-dialog.ts';
import { openExportDialog } from './export-dialog.ts';
import { replaceMissingFile } from './replace-missing.ts';

/**
 * The dialog's host for `state`'s project; `makeJob` makes the job from the project as it is
 * now (after a file was replaced).
 */
function exportDialogHost(state: StudioState, makeJob: () => ExportJob): ExportDialogHost {
  const files = libraryFileChooser((message, kind) => showToast(message, kind));
  return {
    marks: { ...state.committed.inOut, end: timelineEnd(state.committed.timeline) },
    missing: (job) => findOfflineMedia(job, hasAsset),
    replace: (sha256) => replaceMissingFile(state, files, sha256, makeJob),
  };
}

/** What the export of the project is made from. */
export interface ProjectExport {
  readonly source: ExportSource;
  readonly online: Readonly<ExportOnline>;
  readonly prefs: Prefs;
  /** Whether the player hides the HUD (the video then shows the playfield only). */
  readonly hudHidden: boolean;
  readonly state: StudioState;
  /** Whether the playback the export was asked of is still there (a job is made only then). */
  stillOpen(): boolean;
}

/** Opens the export dialog on the project as it is; resolves when it closes. */
export async function openProjectExport(input: ProjectExport): Promise<void> {
  await refreshAssets();
  if (!input.stillOpen()) return;
  const makeJob = (): ExportJob =>
    buildExportJob({
      source: input.source,
      prefs: input.prefs,
      project: input.state.committed,
      hudHidden: input.hudHidden,
      assets: knownAssets(),
      online: input.online,
    });
  await openExportDialog(makeJob(), exportDialogHost(input.state, makeJob));
}
