import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';

/**
 * Moves a deleted item to the system's trash (`systemTrash`, Electron's `shell.trashItem`).
 * End-to-end tests name a folder to move it to instead (`testTrashDir`, never given in a packaged
 * build), so that they leave nothing in the trash of the machine they run on.
 */
export async function trashItem(
  item: string,
  systemTrash: (item: string) => Promise<void>,
  testTrashDir?: string,
): Promise<void> {
  if (!testTrashDir) return systemTrash(item);
  await mkdir(testTrashDir, { recursive: true });
  await rename(item, path.join(testTrashDir, `${Date.now()}-${path.basename(item)}`));
}
