/**
 * "Add file…": the open dialog (several files at once) lists what importing each would do in the
 * import panel; what the user confirms becomes import jobs, and each file is put in the project's
 * media list as it arrives in the library. Nothing is put on the timeline here.
 */

import type { AssetInfo, FfmpegInfo, MediaInspection } from '@ord/core';
import { rememberAsset } from '../../../assets/asset-catalogue.ts';
import { call } from '../../../ipc.ts';
import { copyIntoLibrary } from '../media-links.ts';
import { showToast } from '../../../ui/toast.ts';
import { describeError } from '../../../messages.ts';
import type { ToastKind } from '../../../messages.ts';
import { judgePrefsOf } from '../../../prefs/media-prefs.ts';
import type { MediaPrefs } from '../../../prefs/media-prefs.ts';
import { openImportPanel } from './import-panel.ts';
import { trackImport } from '../../../assets/import-jobs.ts';
import type { LaterStatus } from '../../../project/later-edit.ts';
import type { ImportEnd } from '../../../assets/import-jobs.ts';

/** What adding files needs of the studio. */
export interface AddFilesHost {
  /** How media files are brought in now (the settings' Media category). */
  prefs(): MediaPrefs;
  toast(message: string, kind?: ToastKind): void;
  /** The settings' ffmpeg row (the panel's Open Settings). */
  openSettings(): void;
  /**
   * Puts the file the library now holds in the project's media list (one step, when the user's
   * edit in progress has ended); tells whether that project is still the one open.
   */
  addToProject(asset: AssetInfo): Promise<LaterStatus>;
}

async function ffmpegNow(): Promise<FfmpegInfo | null> {
  try {
    return await call('ffmpeg.status', {});
  } catch {
    return null;
  }
}

/**
 * What happens to the files of a drop that is put on the timeline or the monitor: a place is held
 * for each while it imports, and what the import came to is told (the files are put in the
 * project, and the user told, by whoever places them).
 */
export interface Placing {
  /** The job `jobId` was started for the file `inspection` describes. */
  started(inspection: MediaInspection, jobId: string): void;
  /** The job of the file `token` ended. */
  ended(token: string, end: ImportEnd): void;
}

/** What the panel and the end of a job tell the user. */
async function ended(
  host: AddFilesHost,
  end: ImportEnd,
  retryAsLink: (() => void) | null,
  placing: boolean,
): Promise<void> {
  const name = end.job.name;
  if (end.asset !== null) {
    rememberAsset(end.asset);
    // A file that is placed is put in the project, and told of, by the placing.
    if (placing) return;
    const project = await host.addToProject(end.asset);
    const added =
      end.job.kind === 'convert'
        ? `${name} is ready: converted and added to the library.`
        : `${name} was added to the library.`;
    const text =
      project === 'other'
        ? `${added} It was not put in the project: another version was opened.`
        : added;
    if (end.job.kind === 'link') {
      // A linked file can be copied into the library afterwards; the clips stay.
      const { sha256 } = end.asset;
      showToast(text, 'success', {
        durationMs: 8000,
        action: { label: 'Copy into library', run: () => void copyIntoLibrary(host, sha256, name) },
      });
      return;
    }
    host.toast(text, 'success');
    return;
  }
  if (end.error?.code === 'CANCELLED') {
    host.toast(`The import of ${name} was cancelled.`, 'info');
    return;
  }
  const message = `${name} could not be imported. ${end.error?.message ?? ''}`.trim();
  if (end.error?.code === 'NO_SPACE' && retryAsLink !== null) {
    // The disk has no room for a copy: the file can be linked instead.
    showToast(message, 'error', {
      durationMs: 15_000,
      action: { label: 'Link to original instead', run: retryAsLink },
    });
    return;
  }
  host.toast(message, 'error');
}

/** Starts the jobs for what the user confirmed in the panel; `placing`: the files go on the timeline or monitor when they arrive. */
export async function startImports(
  host: AddFilesHost,
  inspections: readonly MediaInspection[],
  items: Parameters<typeof call<'media.import'>>[1]['items'],
  placing: Placing | null = null,
): Promise<void> {
  const { jobs } = await call('media.import', { items });
  for (const started of jobs) {
    const inspection = inspections.find((entry) => entry.token === started.token);
    const item = items.find((entry) => entry.token === started.token);
    if (placing !== null && inspection !== undefined) placing.started(inspection, started.jobId);
    trackImport(
      {
        jobId: started.jobId,
        name: inspection?.name ?? 'The file',
        kind:
          inspection?.outcome === 'convert' ? 'convert' : item?.store === 'link' ? 'link' : 'copy',
        copyOf: null,
        label: inspection?.outcome === 'convert' ? (inspection.conversion?.label ?? null) : null,
      },
      (end) => {
        void ended(
          host,
          end,
          placing === null &&
            inspection?.linkable === true &&
            item !== undefined &&
            item.store === 'copy'
            ? () => {
                void startImports(host, [inspection], [{ ...item, store: 'link' }]).catch(
                  (error: unknown) => host.toast(describeError(error), 'error'),
                );
              }
            : null,
          placing !== null,
        );
        // After the file is known to the page, which the placing needs.
        placing?.ended(started.token, end);
      },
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
        // Looks for ffmpeg again when none was found and none was chosen (one the user chose is theirs to fix in the settings).
        const found = await call('ffmpeg.status', {});
        if (!found.found && !found.userChosen) await call('ffmpeg.configure', { token: null });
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
