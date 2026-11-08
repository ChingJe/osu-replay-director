/**
 * The keys the user rebound in the Keyboard shortcuts settings (part of the prefs, see
 * `prefs.ts`), and how they are read back from storage.
 *
 * Only a shortcut row with a single key can be rebound (rows like "1 – 6" or "← / →" keep their
 * keys). A row is named `<screen>.<action>`, e.g. `player.toggleHud`; the shortcut tables give
 * each rebindable row that id, and the key handling and the F1 list both read the table with the
 * overrides applied, so they cannot disagree. Ctrl, Alt and Meta stay the system's, except for
 * the timeline's rows (`studio.*`), whose chords may have Ctrl (or ⌘) and Alt.
 */

import type { KeyChord } from '../keys/shortcuts.ts';

/** Rebound keys by row id; a row not listed keeps its default key. */
export type ShortcutPrefs = Readonly<Record<string, KeyChord>>;

export const DEFAULT_SHORTCUT_PREFS: ShortcutPrefs = Object.freeze({});

/** Most rebound keys kept (there are far fewer rows). */
const MAX_OVERRIDES = 200;

/**
 * Reads the rebound keys: entries whose id is `<library|player|common|studio>.<letters and digits>` and
 * whose chord has a `KeyboardEvent.code` (letters and digits) and a `shift` of true, false or
 * null; anything else is dropped.
 */
export function parseShortcutPrefs(value: unknown): ShortcutPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return DEFAULT_SHORTCUT_PREFS;
  }
  const result: Record<string, KeyChord> = {};
  for (const [id, chord] of Object.entries(value).slice(0, MAX_OVERRIDES)) {
    if (!/^(library|player|common|studio)\.[A-Za-z0-9]+$/.test(id)) continue;
    if (typeof chord !== 'object' || chord === null) continue;
    const { code, shift } = chord as Record<string, unknown>;
    if (typeof code !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(code)) continue;
    if (shift !== true && shift !== false && shift !== null) continue;
    const { ctrl, alt } = chord as Record<string, unknown>;
    // Ctrl and Alt are only for the timeline's keys (`studio.*`).
    const modifiers = id.startsWith('studio.')
      ? { ...(ctrl === true ? { ctrl: true } : {}), ...(alt === true ? { alt: true } : {}) }
      : {};
    result[id] = { code, shift, ...modifiers };
  }
  return result;
}
