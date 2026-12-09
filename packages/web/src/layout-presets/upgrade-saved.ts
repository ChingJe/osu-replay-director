/**
 * Layout presets that an earlier version saved and that use style packs are upgraded here, by the
 * packs installed (the main process knows only its own styles, so what it upgrades leaves out
 * what those clips rank the play among), and written back in the current format at once, so that
 * it is done once. The write is no edit of the user's: the file keeps the time it was saved last,
 * and the file it replaces stays beside it. A preset whose pack is not installed is left as it
 * is, to be upgraded properly when the pack is installed: the page shows what the main process
 * upgraded, which is what it showed before.
 */

import { checkLayoutPreset, upgradeLayoutPreset } from '@ord/core';
import type { LayoutPreset, LayoutPresetStylePack } from '@ord/core';
import { call } from '../ipc.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';

/** Whether every pack the preset carries is installed (or is one of the application's own). */
function packsInstalled(value: unknown): boolean {
  const packs = (value as { stylePacks?: unknown }).stylePacks;
  return (
    Array.isArray(packs) &&
    packs.every((pack: LayoutPresetStylePack) => packSourceOf(pack.id) !== undefined)
  );
}

/**
 * Upgrades and writes back the old layout presets whose packs are installed. A preset that cannot
 * be upgraded or written is left as it is and tried at the next call: nothing breaks.
 */
async function upgradeOnce(): Promise<void> {
  const pending = await call('layoutPresets.pendingUpgrades', {});
  for (const { id, layoutPreset } of pending) {
    if (!packsInstalled(layoutPreset)) continue;
    try {
      const styles = currentStyles();
      const upgraded = upgradeLayoutPreset(layoutPreset, styles);
      const problem = checkLayoutPreset(upgraded, styles);
      if (problem !== null) throw new Error(problem);
      await call('layoutPresets.writeUpgraded', { id, layoutPreset: upgraded as LayoutPreset });
    } catch (error) {
      console.error(`The layout preset ${id} could not be written in the new format:`, error);
    }
  }
}

let running: Promise<void> | null = null;
let again = false;

/**
 * Upgrades the saved layout presets that wait for installed packs; one run at a time, and one more
 * after it when asked meanwhile (the installed packs may have changed).
 */
export function upgradeSavedLayoutPresets(): Promise<void> {
  if (running !== null) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await upgradeOnce().catch((error: unknown) => console.error(error));
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}
