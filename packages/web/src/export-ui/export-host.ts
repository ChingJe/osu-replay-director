/**
 * What the export dialog needs of the studio's project: its In and Out marks and length, which of
 * the files a job reads the library lacks, and replacing one of them.
 */

import { WEBSITE_SCORES, findOfflineMedia } from '@ord/core';
import type {
  AssetRef,
  CardPlaceJudge,
  ExportJob,
  ExportLocal,
  ExportOnline,
  UnsetScoresFrom,
} from '@ord/core';
import type { ExportJobSource, OtherPlayOfJob } from '../export/build-job.ts';
import { timelineEnd } from '@ord/core/edit';
import { hasAsset, knownAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { replaceEverywhere } from '../assets/replace-file.ts';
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
 * The dialog's host for the job of the project `exported` gives, opened in the studio as `state`;
 * `remake` makes the job again with a file replaced in the former.
 */
function exportDialogHost(
  exported: () => StudioProject,
  state: StudioState,
  remake: (replaced: string, by: AssetRef) => ExportJob,
  remember: ExportDialogHost['remember'],
  youtube: ExportDialogHost['youtube'],
  openMixer: () => void,
): ExportDialogHost {
  const files = libraryFileChooser((message, kind) => showToast(message, kind), state);
  const { inOut, timeline } = exported();
  return {
    marks: { ...inOut, end: timelineEnd(timeline) },
    remember,
    youtube,
    openMixer,
    missing: (job) => findOfflineMedia(job, hasAsset),
    replace: (sha256) =>
      replaceMissingFile(exported().timeline, state, files, sha256, (by) => remake(sha256, by)),
  };
}

/** What the export of the project is made from. */
export interface ProjectExport {
  /** The project as it was when `online` was asked for: later edits are not in the job. */
  readonly project: StudioProject;
  readonly source: ExportJobSource;
  readonly online: Readonly<ExportOnline>;
  /**
   * The library's replays the leaderboards list (`BoardPool.exportedLocal`); null when none does.
   */
  readonly local?: Readonly<ExportLocal> | null;
  /** What stands in for the source of a leaderboard nobody chose one for (`buildExportJob`). */
  readonly unsetScoresFrom?: UnsetScoresFrom;
  /** The project's plays besides the first. */
  readonly others?: readonly OtherPlayOfJob[];
  /** The boards the job keeps are those of the cards that draw a place (`buildExportJob`). */
  readonly drawsPlace?: CardPlaceJudge | undefined;
  readonly prefs: Prefs;
  /** Keeps `next` as the player's settings (what the dialog was queued with is among them). */
  onPrefsChange(next: Prefs): void;
  readonly state: StudioState;
  /** The skins that cannot be read, which the video is made without; the project keeps them. */
  readonly without: ReadonlySet<string>;
  readonly youtubeFiles: YoutubeFilesMaker;
  /** Shows the studio's Mixer tab (the dialog's link to the master's loudness). */
  openMixer(): void;
  /** Whether the playback the export was asked of is still there (a job is made only then). */
  stillOpen(): boolean;
}

function projectWithout(project: StudioProject, skins: ReadonlySet<string>): StudioProject {
  return { ...project, ...withoutSkins(project, skins, currentStyles())?.changes };
}

/** Opens the export dialog on the project; resolves when it closes. */
export async function openProjectExport(input: ProjectExport): Promise<void> {
  await refreshAssets();
  if (!input.stillOpen()) return;
  const makeJob = (project: StudioProject): ExportJob =>
    buildExportJob({
      source: input.source,
      prefs: input.prefs,
      project: projectWithout(project, input.without),
      assets: knownAssets(),
      online: input.online,
      local: input.local ?? null,
      unsetScoresFrom: input.unsetScoresFrom ?? WEBSITE_SCORES,
      others: input.others ?? [],
      drawsPlace: input.drawsPlace,
    });
  // The settings are read again when the dialog is queued: they may have changed meanwhile.
  const remember: ExportDialogHost['remember'] = (choice) => {
    input.onPrefsChange(withExportChoice(loadPrefs(), choice));
  };
  let { project } = input;
  const remake = (replaced: string, by: AssetRef): ExportJob => {
    project = { ...project, timeline: replaceEverywhere(project.timeline, replaced, by) };
    return makeJob(project);
  };
  await openExportDialog(
    makeJob(project),
    exportDialogHost(
      () => project,
      input.state,
      remake,
      remember,
      { on: input.prefs.export.youtubeFiles, maker: input.youtubeFiles },
      () => input.openMixer(),
    ),
  );
}
