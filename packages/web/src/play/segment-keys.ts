/**
 * The keys of the player's segments mode: the table's (`SEGMENT_SHORTCUTS`, beside the player's
 * own so that the shortcut list shows them) and undo and redo, which use Ctrl (or ⌘).
 */

import { SEGMENT_SHORTCUTS, matchShortcut } from '../keys/shortcuts.ts';
import type { KeyPress, SegmentAction } from '../keys/shortcuts.ts';

/**
 * The segments mode's action of a key press, null for none: the table's keys, and Ctrl + Z
 * (undo), Ctrl + Shift + Z and Ctrl + Y (redo).
 */
export function segmentKey(press: KeyPress): SegmentAction | null {
  if (press.ctrlKey !== press.metaKey && !press.altKey) {
    if (press.code === 'KeyZ') return press.shiftKey ? 'redo' : 'undo';
    if (press.code === 'KeyY' && !press.shiftKey) return 'redo';
    return null;
  }
  return matchShortcut(SEGMENT_SHORTCUTS, press)?.action ?? null;
}
