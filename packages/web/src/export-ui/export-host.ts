/**
 * What the export dialog needs of the studio's project: its In and Out marks and length, which of
 * the files a job reads the library lacks, and replacing one of them.
 */

import { findOfflineMedia } from '@ord/core';
import type { ExportJob, ExportOnline, ExportSource } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import { hasAsset, knownAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { buildExportJob } from '../export/build-job.ts';
import { withExportChoice } from '../prefs/export-prefs.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { libraryFileChooser } from '../ui/asset-chooser.ts';
import type { StudioState } from '../project/studio-state.ts';
import { showToast } from '../ui/toast.ts';
import type { ExportDialogHost } from './export-dialog.ts';
import { openExportDialog } from './export-dialog.ts';
import { replaceMissingFile } from './replace-missing.ts';

/**
 * The dialog's host for `state`'s project; `makeJob` makes the job from the project as it is
 * now (after a file was replaced).
 */
function exportDialogHost(
  state: StudioState,
  makeJob: () => ExportJob,
  rangeFade: ExportDialogHost['rangeFade'],
  remember: ExportDialogHost['remember'],
  openMixer: () => void,
): ExportDialogHost {
  const files = libraryFileChooser((message, kind) => showToast(message, kind));
  return {
    marks: { ...state.committed.inOut, end: timelineEnd(state.committed.timeline) },
    rangeFade,
    remember,
    openMixer,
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
  /** Keeps `next` as the player's settings (the range fade the dialog was queued with is among them). */
  onPrefsChange(next: Prefs): void;
  readonly state: StudioState;
  /** Shows the studio's Mixer tab (the dialog's link to the master's loudness). */
  openMixer(): void;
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
  const rangeFade = { value: input.prefs.export.rangeFade };
  // The settings are read again when the dialog is queued: they may have changed meanwhile.
  const remember: ExportDialogHost['remember'] = (choice) => {
    input.onPrefsChange(withExportChoice(loadPrefs(), choice));
  };
  await openExportDialog(
    makeJob(),
    exportDialogHost(input.state, makeJob, rangeFade, remember, () => input.openMixer()),
  );
}
