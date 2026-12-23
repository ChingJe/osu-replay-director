/**
 * Writing what the page holds, and finding out whether it is all written: what would lose or
 * leave behind unwritten changes (leaving the player, switching library, exporting a project,
 * closing the window, telling which files nothing uses) asks first.
 */

import { prefsBlocked, flushPrefs } from '../prefs/prefs-store.ts';
import { saveProblem } from '../save-problems.ts';
import { settleProjects, writeStatusOf } from './project-files.ts';

/** Less than the main process gives a page that closes before it closes it unasked (`CLOSE_TIMEOUT_MS`). */
const SETTLE_LIMIT_MS = 5000;

/** Whether `writes` are over within {@link SETTLE_LIMIT_MS} (a folder may not answer). */
async function overInTime(...writes: Promise<void>[]): Promise<boolean> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  const inTime = await Promise.race([
    Promise.all(writes).then(() => true),
    new Promise<false>((resolve) => (limit = setTimeout(resolve, SETTLE_LIMIT_MS, false))),
  ]);
  clearTimeout(limit);
  return inTime;
}

/** Writes the projects and the settings waiting; whether everything is saved now. */
export async function settleSaves(): Promise<boolean> {
  return (await overInTime(settleProjects(), flushPrefs())) && saveProblem() === null;
}

/** Writes the projects waiting; whether the one of the id `idOf` gives then is saved now. */
export async function settleProject(idOf: () => string | null): Promise<boolean> {
  return (await overInTime(settleProjects())) && !writeStatusOf(idOf()).unwritten;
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
