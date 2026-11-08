/**
 * Rebound shortcut keys: the ids of the rebindable rows and the tables with the overrides applied,
 * as the key handling and the F1 list read them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  COMMON_SHORTCUTS,
  LIBRARY_SHORTCUTS,
  PLAYER_SHORTCUTS,
  STUDIO_SHORTCUTS,
  applyShortcutOverrides,
  matchShortcut,
  rowLabels,
  setShortcutOverrides,
  shortcutGroups,
  shortcutLabel,
} from '../src/keys/shortcuts.ts';
import type { KeyChord, KeyPress } from '../src/keys/shortcuts.ts';
import { parseShortcutPrefs } from '../src/prefs/shortcut-prefs.ts';
import { currentConflicts, shortcutEntries } from '../src/keys/shortcut-overrides.ts';

const press = (code: string, shiftKey = false): KeyPress => ({
  code,
  shiftKey,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
});
const chord = (code: string, shift: boolean | null = false): KeyChord => ({ code, shift });

afterEach(() => setShortcutOverrides({}));

describe('the rebindable rows', () => {
  it('are exactly the rows with one key, Esc and F11 aside, each with a unique <screen>.<action> id', () => {
    const ids: string[] = [];
    for (const table of shortcutGroups(null)) {
      for (const row of table.rows) {
        // The timeline's rows (`studio.*`) are all rebindable, see timeline-keys.test.ts.
        if (row.scope === 'timeline') continue;
        // Esc always closes or goes back, F11 is the window's, and the volume display's keys are
        // fixed (they carry Ctrl or Alt): none of these can change.
        const { code, ctrl, alt } = row.bindings[0]!.chord;
        const single =
          row.bindings.length === 1 &&
          code !== 'Escape' &&
          code !== 'F11' &&
          ctrl !== true &&
          alt !== true;
        expect(row.id !== undefined, row.text).toBe(single);
        if (row.id === undefined) continue;
        expect(row.id.startsWith(`${table.screen}.`)).toBe(true);
        ids.push(row.id);
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'player.playPause',
      'player.toggleHud',
      'player.studio',
      'player.preview',
      'library.search',
      'library.musicPreview',
      'library.delete',
      'common.shortcuts',
    ]);
  });

  it('have ids the stored prefs keep', () => {
    const stored = Object.fromEntries(
      shortcutGroups(null)
        .flatMap((table) => table.rows)
        .filter((row) => row.id !== undefined)
        .map((row) => [row.id, chord('KeyQ')]),
    );
    expect(Object.keys(parseShortcutPrefs(stored))).toEqual(Object.keys(stored));
  });
});

describe('applying the overrides', () => {
  it('replaces the key of a listed row and keeps its action and the other rows', () => {
    const table = applyShortcutOverrides(PLAYER_SHORTCUTS, { 'player.toggleHud': chord('KeyJ') });
    const row = table.rows.find((candidate) => candidate.id === 'player.toggleHud')!;
    expect(row.bindings).toEqual([{ chord: chord('KeyJ'), action: { type: 'toggleHud' } }]);
    expect(table.rows.filter((candidate) => candidate !== row)).toEqual(
      PLAYER_SHORTCUTS.rows.filter((candidate) => candidate.id !== 'player.toggleHud'),
    );
  });

  it('leaves a table without a listed row as it is', () => {
    expect(applyShortcutOverrides(LIBRARY_SHORTCUTS, { 'player.playPause': chord('KeyK') })).toBe(
      LIBRARY_SHORTCUTS,
    );
  });

  it('makes the key handling follow the rebound key and drop the old one', () => {
    setShortcutOverrides({ 'player.toggleHud': chord('KeyJ'), 'common.shortcuts': chord('F2') });
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyJ'))?.action).toEqual({ type: 'toggleHud' });
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyH'))).toBeNull();
    expect(matchShortcut(COMMON_SHORTCUTS, press('F2'))?.action).toBe('shortcuts');
    expect(matchShortcut(COMMON_SHORTCUTS, press('F1'))).toBeNull();
    setShortcutOverrides({});
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyH'))?.action).toEqual({ type: 'toggleHud' });
  });

  it('ignores a key saved for a shortcut that no longer exists', () => {
    // The player once had its own fullscreen key (F); a key saved for it changes nothing.
    const stored = parseShortcutPrefs({ 'player.fullscreen': { code: 'KeyH', shift: false } });
    setShortcutOverrides(stored);
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyH'))?.action).toEqual({ type: 'toggleHud' });
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyF'))).toBeNull();
    expect(applyShortcutOverrides(PLAYER_SHORTCUTS, stored)).toBe(PLAYER_SHORTCUTS);
    expect(shortcutEntries(stored)).toEqual(shortcutEntries({}));
    expect(currentConflicts(stored)).toEqual([]);
  });

  it('respects Shift in a rebound key', () => {
    setShortcutOverrides({ 'player.preview': chord('KeyQ', true) });
    expect(matchShortcut(STUDIO_SHORTCUTS, press('KeyQ', true))?.action).toEqual({
      type: 'preview',
    });
    expect(matchShortcut(STUDIO_SHORTCUTS, press('KeyQ'))).toBeNull();
  });

  it('shows the rebound keys in the shortcut list', () => {
    setShortcutOverrides({ 'library.search': chord('KeyK', true) });
    const library = shortcutGroups('library').find((table) => table.screen === 'library')!;
    const row = library.rows.find((candidate) => candidate.id === 'library.search')!;
    expect(rowLabels(row)).toEqual(['Shift+K']);
    expect(shortcutLabel('library.search')).toBe('Shift+K');
    expect(shortcutLabel('common.shortcuts')).toBe('F1');
  });
});
