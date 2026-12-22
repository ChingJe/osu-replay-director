/** Telling a skin that a local installation no longer holds from one that cannot be read now. */

import type { SkinPresence } from '@ord/core';
import type { RecordedSkin } from './skin-record.ts';
import type { SourceEntry } from './source-entry.ts';

/**
 * Where the skin `id` of the installation `entry` stands; `known` is how it was last listed, and
 * `off` that the installation is set not to be read.
 */
export async function localSkinPresence(
  entry: SourceEntry,
  known: RecordedSkin | null,
  id: string,
  off: boolean,
): Promise<SkinPresence> {
  const { items, path: folder } = entry;
  const name = known?.name ?? null;
  if (known !== null && (await items?.skinReachable(id)))
    return { state: 'here', name: known.name };
  const lacks = entry.readFully && (await items?.lacksSkin(id)) === true;
  // Asked again: a new setting may have replaced the installation while it was looked at.
  const lacking = lacks && entry.readFully && entry.path === folder;
  // Only the folder a skin was last listed in proves that it is gone.
  if (lacking && known?.folder === folder) return { state: 'gone', name };
  const away = { state: 'away', name } as const;
  if (off && entry.path === null) return { ...away, reason: 'off' };
  const moved = known !== null && entry.path !== null && known.folder !== entry.path;
  if (lacking || (moved && entry.problem !== null)) {
    return { ...away, reason: 'elsewhere', folder: known?.folder ?? null };
  }
  if (entry.problem !== null || entry.readFully) return { ...away, reason: 'unreadable' };
  const reading = entry.path !== null || entry.shownState() === 'scanning';
  return { ...away, reason: reading ? 'reading' : 'unreadable' };
}
