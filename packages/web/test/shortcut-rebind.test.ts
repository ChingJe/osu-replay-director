/**
 * Rebinding shortcut keys in the settings: the clashes of a key with the other rows, and the
 * overrides after swapping, keeping both or resetting.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  chordConflicts,
  chordsOverlap,
  currentConflicts,
  isBindableChord,
  rebindShortcut,
  resetShortcut,
} from '../src/keys/shortcut-overrides.ts';
import {
  COMMON_SHORTCUTS,
  PLAYER_SHORTCUTS,
  applyShortcutOverrides,
  isRepeatedPlayPause,
  matchCommonShortcut,
  matchShortcut,
  setShortcutOverrides,
  shortcutKeyRefusal,
} from '../src/keys/shortcuts.ts';
import type { KeyChord, KeyPress } from '../src/keys/shortcuts.ts';

const press = (code: string, shiftKey = false): KeyPress => ({
  code,
  shiftKey,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
});
const chord = (code: string, shift: boolean | null = false): KeyChord => ({ code, shift });

afterEach(() => setShortcutOverrides({}));

describe('clashes', () => {
  it('compare the key, and Shift unless either does not care', () => {
    expect(chordsOverlap(chord('KeyH'), chord('KeyH'))).toBe(true);
    expect(chordsOverlap(chord('KeyH'), chord('KeyH', true))).toBe(false);
    expect(chordsOverlap(chord('Escape', null), chord('Escape', true))).toBe(true);
    expect(chordsOverlap(chord('KeyH'), chord('KeyJ'))).toBe(false);
  });

  it('are found on the same screen and with the common rows, not on other screens', () => {
    const texts = (id: string, key: KeyChord) =>
      chordConflicts(id, key, {}).map((entry) => entry.id ?? entry.text);
    // The studio's E is on the player too.
    expect(texts('player.toggleHud', chord('KeyE'))).toEqual(['player.studio']);
    // Keys the player cannot change (the arrows jump, or move the studio's selection).
    expect(texts('player.toggleHud', chord('ArrowLeft'))).toEqual([
      '1 s back / on',
      'Move the selected clips by 1 px (while the monitor has the focus)',
    ]);
    // The library's / is not on the player's screen, the studio's Del is.
    expect(texts('player.toggleHud', chord('Slash'))).toEqual([]);
    expect(texts('player.toggleHud', chord('Delete'))).toEqual([
      'Delete the selected element (hide a built-in one)',
    ]);
    // F1 works everywhere.
    expect(texts('library.search', chord('F1'))).toEqual(['common.shortcuts']);
    expect(texts('common.shortcuts', chord('KeyH'))).toEqual(['player.toggleHud']);
  });

  it('are listed while two rows keep the same key', () => {
    const kept = rebindShortcut({}, 'player.toggleHud', chord('Space'), 'keep');
    expect(currentConflicts(kept).map((group) => group.map((entry) => entry.id))).toEqual([
      ['player.playPause', 'player.toggleHud'],
    ]);
    expect(currentConflicts({})).toEqual([]);
  });
});

describe('rebinding', () => {
  it('stores a new key and drops it again when it is the default', () => {
    const changed = rebindShortcut({}, 'player.toggleHud', chord('KeyJ'), 'swap');
    expect(changed).toEqual({ 'player.toggleHud': chord('KeyJ') });
    expect(rebindShortcut(changed, 'player.toggleHud', chord('KeyH'), 'swap')).toEqual({});
  });

  it('swaps: the row that had the key takes the old one', () => {
    const swapped = rebindShortcut({}, 'player.toggleHud', chord('Space'), 'swap');
    expect(swapped).toEqual({
      'player.toggleHud': chord('Space'),
      'player.playPause': chord('KeyH'),
    });
    setShortcutOverrides(swapped);
    expect(matchShortcut(PLAYER_SHORTCUTS, press('Space'))?.action).toEqual({ type: 'toggleHud' });
    expect(matchShortcut(PLAYER_SHORTCUTS, press('KeyH'))?.action).toEqual({ type: 'playPause' });
    // Swapping back restores both defaults.
    expect(rebindShortcut(swapped, 'player.toggleHud', chord('KeyH'), 'swap')).toEqual({});
  });

  it('keeps both: the first row of the list reacts', () => {
    const kept = rebindShortcut({}, 'player.toggleHud', chord('Space'), 'keep');
    expect(kept).toEqual({ 'player.toggleHud': chord('Space') });
    setShortcutOverrides(kept);
    expect(matchShortcut(PLAYER_SHORTCUTS, press('Space'))?.action).toEqual({ type: 'playPause' });
  });

  it('leaves rows that cannot be rebound as they are when swapping', () => {
    expect(rebindShortcut({}, 'player.toggleHud', chord('ArrowLeft'), 'swap')).toEqual({
      'player.toggleHud': chord('ArrowLeft'),
    });
  });

  it('resets one row, and ignores an unknown id', () => {
    const changed = { 'player.toggleHud': chord('KeyJ'), 'library.search': chord('KeyK') };
    expect(resetShortcut(changed, 'player.toggleHud')).toEqual({ 'library.search': chord('KeyK') });
    expect(rebindShortcut(changed, 'player.nothing', chord('KeyZ'), 'swap')).toBe(changed);
  });

  it('refuses Esc and modifier keys alone', () => {
    expect(isBindableChord(chord('Escape'))).toBe(false);
    expect(isBindableChord(chord('ShiftLeft', true))).toBe(false);
    expect(isBindableChord(chord('MetaRight'))).toBe(false);
    expect(isBindableChord(chord('KeyJ', true))).toBe(true);
    expect(isBindableChord(chord('F5'))).toBe(true);
  });
});

describe('keys a row may not have', () => {
  it('refuse Tab for every row', () => {
    expect(shortcutKeyRefusal('player.toggleHud', chord('Tab'))).toContain('Tab');
    expect(shortcutKeyRefusal('common.shortcuts', chord('Tab', true))).toContain('Tab');
    expect(shortcutKeyRefusal('player.toggleHud', chord('KeyJ'))).toBeNull();
  });

  it('give the shortcut list only a function key, which types nothing', () => {
    for (const code of ['KeyK', 'Space', 'Enter', 'Digit1', 'Slash', 'Backspace']) {
      expect(shortcutKeyRefusal('common.shortcuts', chord(code)), code).not.toBeNull();
    }
    expect(shortcutKeyRefusal('common.shortcuts', chord('F2'))).toBeNull();
    expect(shortcutKeyRefusal('common.shortcuts', chord('F10', true))).toBeNull();
  });

  it('refuse F11 and F12, which the window takes, for every row', () => {
    for (const code of ['F11', 'F12']) {
      for (const id of ['common.shortcuts', 'player.toggleHud']) {
        expect(shortcutKeyRefusal(id, chord(code)), `${id} ${code}`).toContain('window');
        expect(shortcutKeyRefusal(id, chord(code, true)), `${id} ${code}`).toContain('window');
      }
    }
    // Saved anyway, the default stays.
    const table = applyShortcutOverrides(COMMON_SHORTCUTS, { 'common.shortcuts': chord('F11') });
    expect(table.rows[0]!.bindings[0]!.chord).toEqual(chord('F1'));
  });

  it('are ignored when saved anyway', () => {
    const table = applyShortcutOverrides(COMMON_SHORTCUTS, { 'common.shortcuts': chord('KeyK') });
    expect(table.rows[0]!.bindings[0]!.chord).toEqual(chord('F1'));
  });
});

describe('the shortcut list key in a field', () => {
  /** A stand-in for a focused element that matches `selector` only. */
  const focused = (selector: string) =>
    ({ matches: (query: string) => query === selector }) as unknown as Element;
  const event = (code: string, key: string) => ({ ...press(code), key });

  it('opens the list from a field with a function key, and Esc still closes', () => {
    const field = focused('input, textarea');
    expect(matchCommonShortcut(event('F1', 'F1'), field)).toBe('shortcuts');
    expect(matchCommonShortcut(event('Escape', 'Escape'), field)).toBe('close');
  });

  it('follows a rebound function key in a field', () => {
    setShortcutOverrides({ 'common.shortcuts': chord('F2') });
    expect(matchCommonShortcut(event('F2', 'F2'), focused('input, textarea'))).toBe('shortcuts');
    expect(matchCommonShortcut(event('F1', 'F1'), focused('input, textarea'))).toBeUndefined();
  });
});

describe('holding the play/pause key', () => {
  const held = (code: string) => ({ ...press(code), repeat: true });

  it('ignores the auto-repeat of whichever key plays and pauses', () => {
    expect(isRepeatedPlayPause(held('Space'))).toBe(true);
    expect(isRepeatedPlayPause({ ...press('Space'), repeat: false })).toBe(false);
    setShortcutOverrides({ 'player.playPause': chord('KeyK') });
    expect(isRepeatedPlayPause(held('KeyK'))).toBe(true);
    expect(isRepeatedPlayPause(held('Space'))).toBe(false);
    // Other held keys repeat (jumping back and on).
    expect(isRepeatedPlayPause(held('ArrowLeft'))).toBe(false);
  });
});
