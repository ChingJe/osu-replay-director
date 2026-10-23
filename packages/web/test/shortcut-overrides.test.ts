/**
 * Rebound shortcut keys: the ids of the rebindable rows and the tables with the overrides applied,
 * as the key handling and the F1 list read them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  COMMON_SHORTCUTS,
  LIBRARY_SHORTCUTS,
  PLAYER_SHORTCUTS,
  SEGMENT_SHORTCUTS,
  applyShortcutOverrides,
  matchShortcut,
  rowLabels,
  setShortcutOverrides,
  shortcutGroups,
  shortcutLabel,
} from '../src/help/shortcuts.ts';
import type { KeyChord, KeyPress } from '../src/help/shortcuts.ts';
import { parseShortcutPrefs } from '../src/shortcut-prefs.ts';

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
  it('are exactly the rows with one key, Esc aside, each with a unique <screen>.<action> id', () => {
    const ids: string[] = [];
    for (const table of shortcutGroups(null)) {
      for (const row of table.rows) {
        const single = row.bindings.length === 1 && row.bindings[0]!.chord.code !== 'Escape';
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
      'player.fullscreen',
      'player.segments',
      'player.segmentIn',
      'player.segmentOut',
      'player.segmentSplit',
      'player.segmentPreview',
      'library.search',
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

  it('respects Shift in a rebound key', () => {
    setShortcutOverrides({ 'player.segmentSplit': chord('KeyS', true) });
    expect(matchShortcut(SEGMENT_SHORTCUTS, press('KeyS', true))?.action).toBe('split');
    expect(matchShortcut(SEGMENT_SHORTCUTS, press('KeyS'))).toBeNull();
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
