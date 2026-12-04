/**
 * Whether the library's replays changed since a leaderboard read them (a replay was imported or
 * deleted, or the pp the background computation worked out for them arrived): the library
 * announces it with `library.changed` (at most every few seconds), and a board that lists the
 * library's replays reads them again the next time its boards are brought up to date.
 */

import type { OrdBridge } from '@ord/core';
import { onLibraryChanged } from '../ipc.ts';

let generation = 0;
let listening = false;
const listeners = new Set<() => void>();

/** The library's replays changed. */
export function libraryReplaysChanged(): void {
  generation++;
  for (const listener of [...listeners]) listener();
}

/**
 * Calls `listener` after every change of the library's replays (the studio brings its playback's
 * boards up to date); returns the function that stops it.
 */
export function onLibraryReplaysChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How many times the library's replays changed: another number says the rows read are stale. */
export function libraryReplaysGeneration(): number {
  return generation;
}

/** Starts counting the changes the library announces (once, for the window's life). */
export function watchLibraryReplays(ord: Pick<OrdBridge, 'on'> | undefined): void {
  // A bridge that cannot listen (a partial one in a test) announces nothing.
  if (listening || typeof ord?.on !== 'function') return;
  listening = true;
  onLibraryChanged(ord, (kinds) => {
    if (kinds.includes('replays')) libraryReplaysChanged();
  });
}
