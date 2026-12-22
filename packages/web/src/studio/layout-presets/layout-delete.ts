/**
 * Deleting a saved layout preset from the Layouts tab: after the user agrees, the layout preset
 * goes, and the pictures only it used are offered for removal too (those of no other layout
 * preset, project or job).
 */

import type { StoredLayoutPreset } from '@ord/core';
import { call } from '../../ipc.ts';
import { confirmLayoutPresetDelete } from '../../layout-presets-ui/layout-preset-dialogs.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import { describeError } from '../../messages.ts';
import { newlyUnused, removeUnusedAssets, unusedAssets } from '../../project/asset-keep.ts';
import type { UnusedAsset } from '../../project/asset-keep.ts';
import type { ToastKind } from '../../messages.ts';
import { confirmUnused } from '../media-library/confirm.ts';
import { removalText } from '../media-library/remove-unused.ts';

/** Deletes `stored` after asking; `fail` is told when the delete itself failed. */
export async function deleteLayoutPreset(
  stored: StoredLayoutPreset,
  library: Pick<LayoutPresetLibrary, 'refresh'>,
  toast: (message: string, kind?: ToastKind) => void,
  fail: (error: unknown) => void,
): Promise<void> {
  if (!(await confirmLayoutPresetDelete(stored.layoutPreset.manifest.name))) return;
  // The unused files before the delete: what it frees is what is new afterwards, so that
  // unrelated files nobody uses are not offered along with it.
  let before: UnusedAsset[] | null = null;
  try {
    before = await unusedAssets();
  } catch (error) {
    // Nothing was deleted yet; the files are simply not checked.
    console.error(error);
  }
  try {
    await call('layoutPresets.delete', { id: stored.id });
  } catch (error) {
    fail(error);
    return;
  }
  toast(`Deleted ${stored.layoutPreset.manifest.name}`);
  try {
    await library.refresh();
  } catch (error) {
    // It is gone: only the list on the screen is old, which is not told as a failed delete.
    console.error(error);
    toast(`The list of layout presets could not be updated: ${describeError(error)}`, 'error');
  }
  if (before === null) return;
  try {
    // The pictures only it used go with it: those of no other layout preset, project or job,
    // listed to the user before they are removed.
    const freed = newlyUnused(before, await unusedAssets());
    if (freed.length > 0 && (await confirmUnused(freed))) {
      const removal = await removeUnusedAssets(freed);
      if (removal.problem !== null) toast(removalText(removal), 'error');
      else if (removal.used > 0) toast(removalText(removal));
    }
  } catch (error) {
    console.error(error);
    toast(
      `${stored.layoutPreset.manifest.name} was deleted, but its files could not be checked: ${describeError(error)}`,
      'error',
    );
  }
}
