/**
 * The page's export mode, in the hidden render window (`#export`): instead of the library it
 * takes jobs from the main process (`exportWorker.next`, again on `exportWorker.wake`) and runs
 * each: load (`loadExport`), mix the audio (`planMix`, `mix`, `measureLoudness`,
 * `normalizationGain`), encode it, draw and encode every frame, then `exportWorker.finish`.
 * Progress goes out at most 4 times a second (`exportWorker.progress`); when its answer says the
 * job was cancelled, or anything fails, the run stops, releases the renderer and calls
 * `exportWorker.fail` with a message for the user.
 */

import type { OrdBridge } from '@ord/core';

/** Starts the export mode; resolves when the page is ready for jobs. */
export function startExportMode(bridge: OrdBridge): Promise<void> {
  void bridge;
  return Promise.reject(new Error('not implemented'));
}
