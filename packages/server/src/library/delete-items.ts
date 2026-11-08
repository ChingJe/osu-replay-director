/**
 * Deleting imported items: a beatmap set's or skin's folder, a replay's file. The files go to
 * the system's trash, which only the desktop shell can reach, so the caller passes the step
 * that moves a path there; the library then forgets the item. Items of the local osu!
 * installations and the built-in skins are never deleted.
 *
 * Replays of a deleted beatmap set are kept: they are listed without a beatmap until it is
 * imported again.
 */

import { isLocalSource, parseLibraryId } from '@ord/core';
import type { DeleteResult, LibraryItemKey } from '@ord/core';
import { OrdError, toIpcError } from '../errors.ts';
import { isLockError } from '../file-locks.ts';
import { importedItemPath } from './imported.ts';
import type { ImportedItems, LibraryWarn } from './imported.ts';

/** Moves a file or folder to the system's trash; rejects when it cannot. */
export type TrashItem = (path: string) => Promise<void>;

/**
 * Whether a failure to move `error`'s file to the trash is a lock: an errno lock code, or the
 * message Windows gives a file another program holds open (the trash reports no code).
 */
export function isTrashLock(error: unknown): boolean {
  if (isLockError(error)) return true;
  const message = error instanceof Error ? error.message : String(error);
  // 0x80070020 and 0x80070021: the sharing and lock violations of a file held open on Windows.
  return /being used by another process|0x8007002[01]|EBUSY/i.test(message);
}

/** The path of the imported item `item`; throws READ_ONLY or NOT_FOUND. */
function importedPath(items: ImportedItems, item: LibraryItemKey): string {
  const ref = parseLibraryId(item.id);
  if (ref !== null && (isLocalSource(ref.source) || ref.source === 'builtin')) {
    throw new OrdError('READ_ONLY', 'Only imported items can be deleted.');
  }
  const found = ref?.source === 'imported' ? importedItemPath(items, item.kind, ref.id) : null;
  if (found === null) throw new OrdError('NOT_FOUND', 'Not found.');
  return found;
}

/** Deletes one item: to the trash, then out of the library's lists. */
async function deleteOne(
  items: ImportedItems,
  item: LibraryItemKey,
  trash: TrashItem,
  warn: LibraryWarn,
): Promise<void> {
  const target = importedPath(items, item);
  try {
    await trash(target);
  } catch (error) {
    if (isTrashLock(error)) {
      throw new OrdError('IN_USE', 'A file of it is in use; close what uses it and try again.');
    }
    throw error;
  }
  const id = parseLibraryId(item.id)!.id;
  if (item.kind === 'songs') items.songs.remove(id);
  else if (item.kind === 'skins') items.skins.remove(id);
  else {
    try {
      await items.replays.remove(id);
    } catch (error) {
      // The file is gone, so the next start drops it from the index anyway.
      warn('The replay index could not be saved after a delete; it is rebuilt next start.', error);
    }
  }
}

/**
 * Deletes `keys` one after the other (each in the importer's queue, so never during an
 * import), one result per item in the same order; one failing does not stop the others.
 */
export async function deleteImportedItems(
  items: ImportedItems,
  keys: readonly LibraryItemKey[],
  trash: TrashItem,
  warn: LibraryWarn,
): Promise<DeleteResult[]> {
  const results: DeleteResult[] = [];
  for (const item of keys) {
    try {
      await items.importer.exclusive(() => deleteOne(items, item, trash, warn));
      results.push({ kind: item.kind, id: item.id, ok: true });
    } catch (error) {
      const ipcError = toIpcError(error);
      if (ipcError.code === 'INTERNAL') warn(`Deleting ${item.id} failed.`, error);
      results.push({ kind: item.kind, id: item.id, ok: false, error: ipcError });
    }
  }
  return results;
}
