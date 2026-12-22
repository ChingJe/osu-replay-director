/**
 * Which plays of the Projects tab are folded. It is kept in memory only (every group is open
 * again after the app restarts), and read by the tab each time it draws.
 */

import { playKeyOf } from '@ord/core';
import type { ProjectPlay } from '@ord/core';

const folded = new Set<string>();
/** The play the tab is to scroll to when it next draws (the studio's "Show in Projects"). */
let revealed: string | null = null;

/** Whether the play with this key is folded. */
export function isFolded(key: string): boolean {
  return folded.has(key);
}

export function unfold(key: string): void {
  folded.delete(key);
}

/** Folds the play with this key, or opens it again; whether it is folded now. */
export function toggleFolded(key: string): boolean {
  if (folded.delete(key)) return false;
  folded.add(key);
  return true;
}

/** The tab is to show `play`'s versions: open, and brought into view when the tab is drawn. */
export function revealPlay(play: ProjectPlay): void {
  const key = playKeyOf(play);
  folded.delete(key);
  revealed = key;
}

/** The key of the play to bring into view; asking takes it (it is brought into view once). */
export function takeRevealed(): string | null {
  const key = revealed;
  revealed = null;
  return key;
}
