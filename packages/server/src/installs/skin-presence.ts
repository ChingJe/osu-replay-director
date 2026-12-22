/** Telling a skin that a local installation no longer holds from one that cannot be read now. */

import { foldName } from '@ord/core';
import type { SkinPresence } from '@ord/core';
import { isGone } from '../model/skin-record.ts';
import type { RecordedSkin } from '../model/skin-record.ts';
import type { SourceEntry } from './source-entry.ts';

/**
 * Where the skin `id` of the installation `entry` stands; `known` is what the record says of it,
 * and `off` that the installation is set not to be read.
 */
export async function localSkinPresence(
  entry: SourceEntry,
  known: RecordedSkin | null,
  id: string,
  off: boolean,
): Promise<SkinPresence> {
  const name = known?.name ?? null;
  if (known !== null && (await entry.items?.skinReachable(id))) {
    return { state: 'here', name: known.name };
  }
  if (isGone(known)) return { state: 'gone', name };
  const away = { state: 'away', name } as const;
  const { path: folder } = entry;
  if (off && folder === null) return { ...away, reason: 'off' };
  const held = entry.heldSkins();
  const lacking = held !== null && !held.has(foldName(id));
  const other = known !== null && folder !== null && !known.folders.includes(folder);
  if (lacking || (other && (entry.problem !== null || entry.readFully))) {
    return { ...away, reason: 'elsewhere', folder: known?.folders.at(-1) ?? null };
  }
  if (entry.problem !== null || entry.readFully) return { ...away, reason: 'unreadable' };
  const reading = folder !== null || entry.shownState() === 'scanning';
  return { ...away, reason: reading ? 'reading' : 'unreadable' };
}
