/**
 * Rebinding shortcut keys (the settings' Keyboard shortcuts): which rows can be rebound, which
 * other rows a key would clash with, and the overrides after a change (swapping the two keys,
 * or keeping both). Pure functions over the tables of `shortcuts.ts`, so that they can be
 * tested.
 *
 * Two keys clash when the same key could set off both rows on one screen: rows of the same
 * screen and scope (a row with a scope, like the timeline's, only clashes with rows of that
 * scope), or a row that works everywhere and any other. When both are kept, the first row of
 * the list reacts (see `matchShortcut`).
 */

import { applyShortcutOverrides, defaultShortcutTables, rowLabels } from './shortcuts.ts';
import type {
  HelpScreen,
  KeyChord,
  KeyScope,
  ShortcutOverrides,
  ShortcutRow,
} from './shortcuts.ts';

/** One row of the shortcut tables, as the settings list it. */
export interface ShortcutEntry {
  /** The row's id; null for a row that cannot be rebound. */
  readonly id: string | null;
  readonly screen: HelpScreen;
  /** Where on the screen its keys work; undefined: everywhere on it. */
  readonly scope: KeyScope | undefined;
  /** The heading of its table ("Player", "Segments"). */
  readonly group: string;
  readonly text: string;
  /** Its keys now. */
  readonly chords: readonly KeyChord[];
  /** How its keys are written, one entry per key cap ("Space"; "1 – 6"). */
  readonly labels: readonly string[];
  /** Its default key, for a row that can be rebound. */
  readonly defaultChord: KeyChord | null;
}

/**
 * Whether a press could match both chords (the same key and the same Ctrl and Alt; Shift alike,
 * or either not caring).
 */
export function chordsOverlap(a: KeyChord, b: KeyChord): boolean {
  return (
    a.code === b.code &&
    (a.shift === null || b.shift === null || a.shift === b.shift) &&
    (a.ctrl ?? false) === (b.ctrl ?? false) &&
    (a.alt ?? false) === (b.alt ?? false)
  );
}

/** Whether `a` and `b` are the same chord. */
export function sameChord(a: KeyChord, b: KeyChord): boolean {
  return (
    a.code === b.code &&
    a.shift === b.shift &&
    (a.ctrl ?? false) === (b.ctrl ?? false) &&
    (a.alt ?? false) === (b.alt ?? false)
  );
}

function entryOf(
  row: ShortcutRow<unknown>,
  defaults: ShortcutRow<unknown>,
  screen: HelpScreen,
  group: string,
): ShortcutEntry {
  return {
    id: row.id ?? null,
    screen,
    scope: row.scope,
    group,
    text: row.text,
    chords: row.bindings.map((binding) => binding.chord),
    labels: rowLabels(row),
    defaultChord: row.id === undefined ? null : (defaults.bindings[0]?.chord ?? null),
  };
}

/** Every row of every table, in the list's order, with the keys of `overrides`. */
export function shortcutEntries(overrides: ShortcutOverrides): ShortcutEntry[] {
  return defaultShortcutTables().flatMap((table) => {
    const current = applyShortcutOverrides(table, overrides);
    return current.rows.map((row, i) => entryOf(row, table.rows[i]!, table.screen, table.title));
  });
}

/** Whether rows of `a` and `b` can be set off by the same press. */
function sameScope(a: ShortcutEntry, b: ShortcutEntry): boolean {
  if (a.scope === 'volumeDisplay' || b.scope === 'volumeDisplay') return false;
  if (a.screen === 'common' || b.screen === 'common') return true;
  return a.screen === b.screen && a.scope === b.scope;
}

/** The other rows that `chord` would clash with if row `id` had it. */
export function chordConflicts(
  id: string,
  chord: KeyChord,
  overrides: ShortcutOverrides,
): ShortcutEntry[] {
  const entries = shortcutEntries(overrides);
  const own = entries.find((entry) => entry.id === id);
  if (own === undefined) return [];
  return entries.filter(
    (entry) =>
      entry.id !== id &&
      sameScope(entry, own) &&
      entry.chords.some((other) => chordsOverlap(other, chord)),
  );
}

/** Groups of rows that share a key now (the user kept both), for the settings' warning. */
export function currentConflicts(overrides: ShortcutOverrides): ShortcutEntry[][] {
  const groups: ShortcutEntry[][] = [];
  const seen = new Set<string>();
  for (const entry of shortcutEntries(overrides)) {
    // A row with no key (the Resolve set has none for cutting all tracks) clashes with nothing.
    if (entry.id === null || seen.has(entry.id) || entry.chords[0] === undefined) continue;
    const others = chordConflicts(entry.id, entry.chords[0], overrides);
    if (others.length === 0) continue;
    for (const other of others) if (other.id !== null) seen.add(other.id);
    seen.add(entry.id);
    groups.push([entry, ...others]);
  }
  return groups;
}

/** `overrides` with row `id` set to `chord`, dropping the entry when it is the default. */
function withChord(
  overrides: ShortcutOverrides,
  id: string,
  chord: KeyChord,
  defaults: readonly ShortcutEntry[],
): ShortcutOverrides {
  const { [id]: _old, ...rest } = overrides;
  const fallback = defaults.find((entry) => entry.id === id)?.defaultChord;
  return fallback && sameChord(fallback, chord) ? rest : { ...rest, [id]: chord };
}

/**
 * The overrides after row `id` gets `chord`. `swap`: each rebindable row that clashed takes the
 * key `id` had (rows that cannot be rebound are left as they are). `keep`: the others keep the
 * key too, and the first row of the list reacts to it.
 */
export function rebindShortcut(
  overrides: ShortcutOverrides,
  id: string,
  chord: KeyChord,
  mode: 'swap' | 'keep',
): ShortcutOverrides {
  const defaults = shortcutEntries({});
  const before = shortcutEntries(overrides).find((entry) => entry.id === id);
  if (before === undefined) return overrides;
  let next = withChord(overrides, id, chord, defaults);
  // A row with no key has none to hand over, so a swap with it is a `keep`.
  const old = before.chords[0];
  if (mode === 'swap' && old !== undefined) {
    for (const other of chordConflicts(id, chord, overrides)) {
      if (other.id !== null) next = withChord(next, other.id, old, defaults);
    }
  }
  return next;
}

/** The overrides without row `id`'s: it gets its default key back. */
export function resetShortcut(overrides: ShortcutOverrides, id: string): ShortcutOverrides {
  const { [id]: _old, ...rest } = overrides;
  return rest;
}

/** Whether `chord` is a key a shortcut may have: not a modifier alone and not Esc. */
export function isBindableChord(chord: KeyChord): boolean {
  if (chord.code === 'Escape') return false;
  return !/^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/.test(chord.code);
}
