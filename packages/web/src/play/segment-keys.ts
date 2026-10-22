/**
 * The keys of the player's segments mode, as a table like the player's own (`PLAYER_SHORTCUTS`),
 * so that a shortcut list can show them. T works in the player at any time; the others while the
 * mode is on. Undo and redo use Ctrl (or ⌘), which the tables leave out: `segmentKey` matches
 * them on its own.
 */

import { matchShortcut } from '../help/shortcuts.ts';
import type { KeyChord, KeyPress, ShortcutTable } from '../help/shortcuts.ts';

/** What a key does in the segments mode. */
export type SegmentAction =
  'toggle' | 'in' | 'out' | 'split' | 'delete' | 'preview' | 'undo' | 'redo';

const key = (code: string): KeyChord => ({ code, shift: false });

export const SEGMENT_SHORTCUTS: ShortcutTable<SegmentAction> = {
  screen: 'player',
  title: 'Segments',
  rows: [
    { bindings: [{ chord: key('KeyT'), action: 'toggle' }], text: 'Segments mode on / off' },
    { bindings: [{ chord: key('KeyI'), action: 'in' }], text: 'In point at the playhead' },
    { bindings: [{ chord: key('KeyO'), action: 'out' }], text: 'Out point at the playhead' },
    {
      bindings: [{ chord: key('KeyS'), action: 'split' }],
      text: 'Split the segment at the playhead',
    },
    {
      bindings: [
        { chord: key('Delete'), action: 'delete' },
        { chord: key('Backspace'), action: 'delete' },
      ],
      text: 'Delete the selected segment',
      label: 'Del',
    },
    { bindings: [{ chord: key('KeyP'), action: 'preview' }], text: 'Preview the whole video' },
  ],
};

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
