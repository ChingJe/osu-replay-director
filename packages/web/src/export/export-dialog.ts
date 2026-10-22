/**
 * The export dialog (from the player's "Export video…", Ctrl+E): the export defaults with this
 * job's overrides (encoder, size, frame rate, quality, motion blur, loudness, folder, name), the
 * file name preview, the video's length (with intro, outro and transitions) and the estimated
 * render time; "Export" queues the job (`export.enqueue`) and "Save job file…" writes it as JSON
 * for the command line. The queue panel (`queue-panel.ts`) then shows its progress.
 */

import type { ExportJob } from '@ord/core';

/** Opens the dialog for `job` (from `buildExportJob`); resolves when it closes. */
export function openExportDialog(job: ExportJob): Promise<void> {
  void job;
  return Promise.reject(new Error('not implemented'));
}
