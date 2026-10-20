/** Telling whether the lists of a source changed, without keeping copies of them. */

import { createHash } from 'node:crypto';
import type { BeatmapSetInfo, ReplayInfo, SkinInfo } from '@ord/core';

/** A digest of each list of a source. */
export interface ListsFingerprint {
  songs: string;
  skins: string;
  replays: string;
}

function digest(items: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(items)).digest('hex');
}

/** The fingerprint of the lists given (in the order the source lists them). */
export function listsFingerprint(
  sets: readonly BeatmapSetInfo[],
  skins: readonly SkinInfo[],
  replays: readonly ReplayInfo[],
): ListsFingerprint {
  return { songs: digest(sets), skins: digest(skins), replays: digest(replays) };
}

/** The fingerprint of a source that lists nothing. */
export const EMPTY_LISTS: ListsFingerprint = listsFingerprint([], [], []);
