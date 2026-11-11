/**
 * "Add file…": the open dialog (several files at once) lists what importing each would do in the
 * import panel; what the user confirms becomes import jobs, and each file is put in the project's
 * media list as it arrives in the library. Nothing is put on the timeline here.
 */

import type { AssetInfo, FfmpegInfo, MediaInspection } from '@ord/core';
import { rememberAsset } from '../../../assets/asset-catalogue.ts';
import { call } from '../../../ipc.ts';
import { describeError } from '../../../messages.ts';
import type { ToastKind } from '../../../messages.ts';
import { judgePrefsOf } from '../../../prefs/media-prefs.ts';
import type { MediaPrefs } from '../../../prefs/media-prefs.ts';
import { openImportPanel } from './import-panel.ts';
import { trackImport } from './import-jobs.ts';
import type { ImportEnd } from './import-jobs.ts';

/** What adding files needs of the studio. */
export interface AddFilesHost {
  /** How media files are brought in now (the settings' Media category). */
  prefs(): MediaPrefs;
  toast(message: string, kind?: ToastKind): void;
  /** The settings' ffmpeg row (the panel's Open Settings). */
  openSettings(): void;
  /** Puts the file the library now holds in the project's media list (one step). */
  addToProject(asset: AssetInfo): void;
  /** Keeps how fast this computer converted, for the next estimate. */
  convertSpeed(pixelsPerSecond: number): void;
}

async function ffmpegNow(): Promise<FfmpegInfo | null> {
  try {
    return await call('ffmpeg.status', {});
  } catch {
    return null;
  }
}

/** What the panel and the end of a job tell the user. */
function ended(host: AddFilesHost, end: ImportEnd): void {
  const name = end.job.name;
  if (end.asset !== null) {
    rememberAsset(end.asset);
    if (end.speed !== null) host.convertSpeed(end.speed);
    host.addToProject(end.asset);
    host.toast(
      end.job.kind === 'convert'
        ? `${name} is ready: converted and added to the library.`
        : `${name} was added to the library.`,
      'success',
    );
    return;
  }
  if (end.error?.code === 'CANCELLED') {
    host.toast(`The import of ${name} was cancelled.`, 'info');
    return;
  }
  host.toast(`${name} could not be imported. ${end.error?.message ?? ''}`.trim(), 'error');
}

/** Starts the jobs for what the user confirmed in the panel. */
async function startImports(
  host: AddFilesHost,
  inspections: readonly MediaInspection[],
  items: Parameters<typeof call<'media.import'>>[1]['items'],
): Promise<void> {
  const { jobs } = await call('media.import', { items });
  for (const started of jobs) {
    const inspection = inspections.find((entry) => entry.token === started.token);
    const item = items.find((entry) => entry.token === started.token);
    trackImport(
      {
        jobId: started.jobId,
        name: inspection?.name ?? 'The file',
        kind:
          inspection?.outcome === 'convert' ? 'convert' : item?.store === 'link' ? 'link' : 'copy',
        copyOf: null,
      },
      (end) => ended(host, end),
    );
  }
}

/** Shows the open dialog and the import panel, and starts the imports; never rejects (a failure is told with a toast). */
export async function addFiles(host: AddFilesHost): Promise<void> {
  try {
    let inspections = await call('dialog.pickMedia', {
      multiple: true,
      prefs: judgePrefsOf(host.prefs()),
    });
    if (inspections.length === 0) return;
    const items = await openImportPanel(inspections, {
      ffmpeg: ffmpegNow,
      openSettings: host.openSettings,
      recheck: async (tokens) => {
        await call('ffmpeg.status', {});
        inspections = await call('media.inspect', {
          tokens: [...tokens],
          prefs: judgePrefsOf(host.prefs()),
        });
        return inspections;
      },
    });
    if (items === null || items.length === 0) return;
    await startImports(host, inspections, items);
  } catch (error) {
    host.toast(describeError(error), 'error');
  }
}
