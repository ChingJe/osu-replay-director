/**
 * Deleting a file from the library, from the Media tab. The confirmation is the one every removal
 * from the library shares (see `library-removal.ts`); the file then goes to the system's trash at
 * once (see `trash-asset.ts`); the toast says so and has no Undo: the file comes back from the
 * trash, and Ctrl+Z only takes back the project's own edits.
 */

import type { AssetRef } from '@ord/core';
import { knownAssets } from '../../assets/asset-catalogue.ts';
import { trashAsset } from '../../assets/trash-asset.ts';
import { showToast } from '../../ui/toast.ts';
import { askRemoval } from './library-removal.ts';
import type { RemovalProject } from './library-removal.ts';

/**
 * Deletes `asset` from the library as the confirmation says (see the module's notes). Resolves
 * once the file is in the trash (or could not be moved); never rejects.
 */
export async function deleteFromLibrary(project: RemovalProject, asset: AssetRef): Promise<void> {
  const known = knownAssets().get(asset.sha256);
  const answer = await askRemoval(
    'delete',
    [
      {
        sha256: asset.sha256,
        name: asset.name,
        linked: false,
        copied: false,
        onDisk: known?.bytes ?? 0,
      },
    ],
    project,
  );
  if (answer.status === 'failed') {
    showToast(answer.message, 'error');
    return;
  }
  if (answer.status === 'cancelled') return;
  const { removed, problem } = await answer.carryOut(async () => {
    const failed = await trashAsset(asset.sha256, asset.name);
    if (failed === null) return [asset.sha256];
    showToast(failed, 'error');
    return [];
  });
  if (problem !== null) showToast(problem, 'error');
  else if (removed.length > 0) {
    showToast(
      `Moved “${asset.name}” to the trash${answer.affects === null ? '' : ` · ${answer.affects} show Media offline`}`,
      'info',
    );
  }
}
