/**
 * What the export dialog needs of the studio's project: its In and Out marks and length, which of
 * the files a job reads the library lacks, and replacing one of them.
 */

import { findOfflineMedia } from '@ord/core';
import type { CardPlaceJudge, ExportJob, ExportLocal, ExportOnline } from '@ord/core';
import type { ExportJobSource } from '../export/build-job.ts';
import { timelineEnd } from '@ord/core/edit';
import { hasAsset, knownAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { buildExportJob } from '../export/build-job.ts';
import { withExportChoice } from '../prefs/export-prefs.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { libraryFileChooser } from '../ui/asset-chooser.ts';
import type { StudioProject } from '../project/project.ts';
import { withoutSkins } from '../project/skin-replacement.ts';
import type { StudioState } from '../project/studio-state.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { showToast } from '../ui/toast.ts';
import type { ExportDialogHost } from './export-dialog.ts';
import { openExportDialog } from './export-dialog.ts';
import { replaceMissingFile } from './replace-missing.ts';
import type { YoutubeFilesMaker } from './youtube-row.ts';

/**
 * The dialog's host for `state`'s project; `makeJob` makes the job from the project as it is
 * now (after a file was replaced).
 */
function exportDialogHost(
  state: StudioState,
  makeJob: () => ExportJob,
  remember: ExportDialogHost['remember'],
  youtube: ExportDialogHost['youtube'],
  openMixer: () => void,
): ExportDialogHost {
  const files = libraryFileChooser((message, kind) => showToast(message, kind), state);
  return {
    marks: { ...state.committed.inOut, end: timelineEnd(state.committed.timeline) },
    remember,
    youtube,
    openMixer,
    missing: (job) => findOfflineMedia(job, hasAsset),
    replace: (sha256) => replaceMissingFile(state, files, sha256, makeJob),
  };
}

/** What the export of the project is made from. */
export interface ProjectExport {
  readonly source: ExportJobSource;
  readonly online: Readonly<ExportOnline>;
  /**
   * The library's replays the leaderboards list (`WidgetFeed.exportedLocal`); null when none does.
   */
  readonly local?: Readonly<ExportLocal> | null;
  /** The boards the job keeps are those of the cards that draw a place (`buildExportJob`). */
  readonly drawsPlace?: CardPlaceJudge | undefined;
  readonly prefs: Prefs;
  /** Keeps `next` as the player's settings (what the dialog was queued with is among them). */
  onPrefsChange(next: Prefs): void;
  readonly state: StudioState;
  /** The skins that cannot be read, which the video is made without; the project keeps them. */
  readonly without: ReadonlySet<string>;
  /** Makes the project's thumbnail and YouTube text. */
  readonly youtubeFiles: YoutubeFilesMaker;
  /** Shows the studio's Mixer tab (the dialog's link to the master's loudness). */
  openMixer(): void;
  /** Whether the playback the export was asked of is still there (a job is made only then). */
  stillOpen(): boolean;
}

function projectWithout(project: StudioProject, skins: ReadonlySet<string>): StudioProject {
  return { ...project, ...withoutSkins(project, skins, currentStyles())?.changes };
}

/** Opens the export dialog on the project as it is; resolves when it closes. */
export async function openProjectExport(input: ProjectExport): Promise<void> {
  await refreshAssets();
  if (!input.stillOpen()) return;
  const makeJob = (): ExportJob =>
    buildExportJob({
      source: input.source,
      prefs: input.prefs,
      project: projectWithout(input.state.committed, input.without),
      assets: knownAssets(),
      online: input.online,
      local: input.local ?? null,
      drawsPlace: input.drawsPlace,
    });
  // The settings are read again when the dialog is queued: they may have changed meanwhile.
  const remember: ExportDialogHost['remember'] = (choice) => {
    input.onPrefsChange(withExportChoice(loadPrefs(), choice));
  };
  await openExportDialog(
    makeJob(),
    exportDialogHost(
      input.state,
      makeJob,
      remember,
      { on: input.prefs.export.youtubeFiles, maker: input.youtubeFiles },
      () => input.openMixer(),
    ),
  );
}
