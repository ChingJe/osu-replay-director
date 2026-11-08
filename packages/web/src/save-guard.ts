/**
 * Writing what the page holds, and finding out whether it is all written: what would lose or
 * leave behind unwritten changes (leaving the player, switching library, exporting a project,
 * closing the window, telling which files nothing uses) asks first.
 */

import { prefsBlocked, flushPrefs } from './prefs/prefs-store.ts';
import { saveProblem } from './save-problems.ts';
import { settleTrashes } from './assets/trash-queue.ts';
import { flushProjects } from './studio/project-files.ts';

/**
 * Writes the projects and the settings waiting; whether everything is saved now. With `trashes`,
 * the files deleted from the library that wait for their Undo go to the trash too, which the
 * callers that end the page's hold on the library ask for (the window closing, the library
 * folder changing, a project file exported); reading the storage sizes does not.
 */
export async function settleSaves(options: { trashes?: boolean } = {}): Promise<boolean> {
  await Promise.all([
    flushProjects(),
    flushPrefs(),
    options.trashes === true ? settleTrashes() : undefined,
  ]);
  return saveProblem() === null;
}

/**
 * Tries to save again (the "Retry" of the page's Not saved mark); whether everything is saved.
 * Settings that could not be read are read again by loading the page anew.
 */
export async function retrySaves(): Promise<boolean> {
  if (prefsBlocked()) {
    window.location.reload();
    return false;
  }
  return settleSaves();
}
