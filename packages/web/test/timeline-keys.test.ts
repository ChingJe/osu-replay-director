/**
 * The timeline's two key presets: their tables, matching with Ctrl and Alt, key-by-key
 * overrides on top of a preset, clashes, refusals and the stored form.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyShortcutOverrides,
  chordLabel,
  matchShortcut,
  matchTimelineKey,
  setShortcutOverrides,
  setTimelineKeymap,
  shortcutGroups,
  shortcutKeyRefusal,
  shortcutLabel,
} from '../src/keys/shortcuts.ts';
import type { KeyChord, KeyPress } from '../src/keys/shortcuts.ts';
import {
  chordConflicts,
  currentConflicts,
  rebindShortcut,
  shortcutEntries,
} from '../src/keys/shortcut-overrides.ts';
import { KEYMAP_PRESETS, parseKeymap, timelineShortcuts } from '../src/keys/timeline-keys.ts';
import type { KeymapPreset } from '../src/keys/timeline-keys.ts';
import { parseShortcutPrefs } from '../src/prefs/shortcut-prefs.ts';

const press = (
  code: string,
  mods: { shift?: boolean; ctrl?: boolean; alt?: boolean; meta?: boolean } = {},
): KeyPress => ({
  code,
  shiftKey: mods.shift ?? false,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  metaKey: mods.meta ?? false,
});

const actionOf = (preset: KeymapPreset, p: KeyPress) =>
  matchShortcut(timelineShortcuts(preset), p)?.action;

afterEach(() => {
  setShortcutOverrides({});
  setTimelineKeymap('premiere');
});

describe('the presets', () => {
  it('have the same actions, each row with an unique studio.* id and a key, save a few that have none', () => {
    const [a, b] = KEYMAP_PRESETS.map((preset) => timelineShortcuts(preset));
    expect(a!.rows.map((row) => row.id)).toEqual(b!.rows.map((row) => row.id));
    const actionsOf = (table: typeof a) =>
      table!.rows.map((row) => new Set(row.bindings.map((x) => JSON.stringify(x.action))).size);
    // The keys of these are for the user to choose.
    const free = ['studio.startVideoHere', 'studio.endVideoHere'];
    const keyless = { premiere: free, resolve: [...free, 'studio.splitAll'] };
    const expected = (none: readonly string[]) =>
      a!.rows.map((row) => (none.includes(row.id!) ? 0 : 1));
    expect(actionsOf(a)).toEqual(expected(keyless.premiere));
    expect(actionsOf(b)).toEqual(expected(keyless.resolve));
    const ids = a!.rows.map((row) => row.id!);
    expect(new Set(ids).size).toBe(ids.length);
    for (const table of [a!, b!]) {
      for (const row of table.rows) {
        expect(row.id).toMatch(/^studio\.[A-Za-z]+$/);
        expect(row.scope).toBe('timeline');
      }
    }
    expect(a!.rows.find((row) => row.id === 'studio.splitAll')!.bindings).toHaveLength(1);
  });

  it('give no key to two rows in either preset', () => {
    for (const preset of KEYMAP_PRESETS) {
      setTimelineKeymap(preset);
      expect(currentConflicts({}), preset).toEqual([]);
    }
  });

  it('are the same object for the same preset', () => {
    expect(timelineShortcuts('resolve')).toBe(timelineShortcuts('resolve'));
    expect(timelineShortcuts('resolve')).not.toBe(timelineShortcuts('premiere'));
  });

  it('read stored names, anything else being Premiere', () => {
    expect(parseKeymap('resolve')).toBe('resolve');
    expect(parseKeymap('premiere')).toBe('premiere');
    expect(parseKeymap('davinci')).toBe('premiere');
    expect(parseKeymap(undefined)).toBe('premiere');
  });
});

describe('the Premiere keys', () => {
  it('split with Ctrl+K, razor with C, toggle the link with Ctrl+L', () => {
    expect(actionOf('premiere', press('KeyK', { ctrl: true }))).toEqual({ type: 'split' });
    expect(actionOf('premiere', press('KeyC'))).toEqual({ type: 'tool', tool: 'razor' });
    expect(actionOf('premiere', press('KeyL', { ctrl: true }))).toEqual({ type: 'link' });
    expect(actionOf('premiere', press('KeyL'))).toEqual({ type: 'shuttle', direction: 'forward' });
  });

  it('ungroup with Ctrl+Shift+G, collapse with Ctrl+Shift+C, and no key for group', () => {
    expect(actionOf('premiere', press('KeyG', { ctrl: true }))).toBeUndefined();
    expect(actionOf('premiere', press('KeyG', { ctrl: true, shift: true }))).toEqual({
      type: 'ungroup',
    });
    expect(actionOf('premiere', press('KeyC', { ctrl: true, shift: true }))).toEqual({
      type: 'collapse',
    });
  });

  it('set and clear the In and Out points and loop', () => {
    expect(actionOf('premiere', press('KeyI'))).toEqual({ type: 'mark', which: 'in' });
    expect(actionOf('premiere', press('KeyO'))).toEqual({ type: 'mark', which: 'out' });
    expect(actionOf('premiere', press('KeyI', { ctrl: true, shift: true }))).toEqual({
      type: 'clearMark',
      which: 'in',
    });
    expect(actionOf('premiere', press('KeyX', { ctrl: true, shift: true }))).toEqual({
      type: 'clearMark',
      which: 'both',
    });
    expect(actionOf('premiere', press('KeyL', { ctrl: true, shift: true }))).toEqual({
      type: 'loop',
    });
  });

  it('delete leaves a gap and Shift+Delete closes it; S is snapping, not a split', () => {
    expect(actionOf('premiere', press('Delete'))).toEqual({ type: 'delete', ripple: false });
    expect(actionOf('premiere', press('Backspace'))).toEqual({ type: 'delete', ripple: false });
    expect(actionOf('premiere', press('Delete', { shift: true }))).toEqual({
      type: 'delete',
      ripple: true,
    });
    expect(actionOf('premiere', press('KeyS'))).toEqual({ type: 'snap' });
  });

  it('nudge with Alt+arrows while the plain arrows step a frame', () => {
    expect(actionOf('premiere', press('ArrowLeft', { alt: true }))).toEqual({
      type: 'nudge',
      frames: -1,
    });
    expect(actionOf('premiere', press('ArrowLeft'))).toEqual({ type: 'frame', frames: -1 });
  });
});

describe('the DaVinci Resolve keys', () => {
  it('select with A, razor with B, snap with N, enable with D', () => {
    expect(actionOf('resolve', press('KeyA'))).toEqual({ type: 'tool', tool: 'select' });
    expect(actionOf('resolve', press('KeyB'))).toEqual({ type: 'tool', tool: 'razor' });
    expect(actionOf('resolve', press('KeyN'))).toEqual({ type: 'snap' });
    expect(actionOf('resolve', press('KeyD'))).toEqual({ type: 'toggleEnabled' });
  });

  it('split with Ctrl+\\ and with Ctrl+B', () => {
    expect(actionOf('resolve', press('Backslash', { ctrl: true }))).toEqual({ type: 'split' });
    expect(actionOf('resolve', press('KeyB', { ctrl: true }))).toEqual({ type: 'split' });
  });

  it('link with Ctrl+Alt+L, ungroup with Ctrl+Alt+Shift+G, and no key for group', () => {
    expect(actionOf('resolve', press('KeyL', { ctrl: true, alt: true }))).toEqual({ type: 'link' });
    expect(actionOf('resolve', press('KeyL', { ctrl: true }))).toBeUndefined();
    expect(actionOf('resolve', press('KeyG', { ctrl: true, alt: true }))).toBeUndefined();
    expect(actionOf('resolve', press('KeyG', { ctrl: true, alt: true, shift: true }))).toEqual({
      type: 'ungroup',
    });
  });

  it('clear marks with Alt+I, Alt+O, Alt+X; loop with Ctrl+/; ripple with Shift+Backspace too', () => {
    expect(actionOf('resolve', press('KeyI', { alt: true }))).toEqual({
      type: 'clearMark',
      which: 'in',
    });
    expect(actionOf('resolve', press('KeyO', { alt: true }))).toEqual({
      type: 'clearMark',
      which: 'out',
    });
    expect(actionOf('resolve', press('KeyX', { alt: true }))).toEqual({
      type: 'clearMark',
      which: 'both',
    });
    expect(actionOf('resolve', press('Slash', { ctrl: true }))).toEqual({ type: 'loop' });
    expect(actionOf('resolve', press('Backspace', { shift: true }))).toEqual({
      type: 'delete',
      ripple: true,
    });
  });

  it('nudge with , and . and zoom with Ctrl+plus / Ctrl+minus / Shift+Z', () => {
    expect(actionOf('resolve', press('Comma'))).toEqual({ type: 'nudge', frames: -1 });
    expect(actionOf('resolve', press('Equal', { ctrl: true }))).toEqual({
      type: 'zoom',
      mode: 'in',
    });
    expect(actionOf('resolve', press('Equal', { ctrl: true, shift: true }))).toEqual({
      type: 'zoom',
      mode: 'in',
    });
    expect(actionOf('resolve', press('KeyZ', { shift: true }))).toEqual({
      type: 'zoom',
      mode: 'fit',
    });
  });
});

describe('fitting the monitor', () => {
  afterEach(() => setTimelineKeymap('premiere'));

  it('is Shift+Z with the Premiere keys and Alt+Z with the Resolve keys, through the key path', () => {
    setTimelineKeymap('premiere');
    expect(matchTimelineKey(press('KeyZ', { shift: true }))?.action).toEqual({
      type: 'monitorFit',
    });
    setTimelineKeymap('resolve');
    expect(matchTimelineKey(press('KeyZ', { alt: true }))?.action).toEqual({ type: 'monitorFit' });
    // Shift+Z still fits the timeline there.
    expect(matchTimelineKey(press('KeyZ', { shift: true }))?.action).toEqual({
      type: 'zoom',
      mode: 'fit',
    });
  });

  it('is a row of the list, and the clash check sees its key', () => {
    expect(timelineShortcuts('premiere').rows.map((row) => row.id)).toContain('studio.monitorFit');
    setTimelineKeymap('premiere');
    expect(
      chordConflicts('studio.zoomFit', { code: 'KeyZ', shift: true }, {}).map((e) => e.id),
    ).toEqual(['studio.monitorFit']);
    setTimelineKeymap('resolve');
    expect(
      chordConflicts('studio.zoomFit', { code: 'KeyZ', alt: true, shift: false }, {}).map(
        (e) => e.id,
      ),
    ).toEqual(['studio.monitorFit']);
  });
});

describe('the mixer tab key', () => {
  it('is Shift+6 with the Premiere keys and Ctrl+6 with the Resolve keys', () => {
    setTimelineKeymap('premiere');
    expect(matchTimelineKey(press('Digit6', { shift: true }))?.action).toEqual({
      type: 'mixerTab',
    });
    // The plain digit stays the player's playback speed.
    expect(matchTimelineKey(press('Digit6'))).toBeFalsy();
    setTimelineKeymap('resolve');
    expect(matchTimelineKey(press('Digit6', { ctrl: true }))?.action).toEqual({ type: 'mixerTab' });
    expect(matchTimelineKey(press('Digit6', { shift: true }))).toBeFalsy();
  });

  it('is a row of the list that no other row of the timeline shares a key with', () => {
    for (const preset of ['premiere', 'resolve'] as const) {
      const rows = timelineShortcuts(preset).rows;
      expect(rows.map((row) => row.id)).toContain('studio.mixerTab');
      const chord = rows.find((row) => row.id === 'studio.mixerTab')!.bindings[0]!.chord;
      expect(chordConflicts('studio.mixerTab', chord, {})).toEqual([]);
    }
  });
});

describe('modifiers', () => {
  it('do not count the Meta key as Ctrl', () => {
    expect(actionOf('premiere', press('KeyK', { meta: true }))).toBeUndefined();
  });

  it('cut every unlocked track with Ctrl+Shift+K in the Premiere set, and have no key of it in Resolve’s', () => {
    expect(actionOf('premiere', press('KeyK', { ctrl: true, shift: true }))).toEqual({
      type: 'splitAll',
    });
    expect(actionOf('resolve', press('KeyK', { ctrl: true, shift: true }))).toBeUndefined();
    // The plain split is on its own key in both.
    expect(actionOf('premiere', press('KeyK', { ctrl: true }))).toEqual({ type: 'split' });
    expect(actionOf('resolve', press('Backslash', { ctrl: true }))).toEqual({ type: 'split' });
  });

  it('must match exactly: an extra Alt or a missing Ctrl does not', () => {
    expect(actionOf('premiere', press('KeyK', { ctrl: true, alt: true }))).toBeUndefined();
    expect(actionOf('premiere', press('KeyK'))).toEqual({ type: 'shuttle', direction: 'pause' });
  });

  it('never let the other screens’ tables match a key with Ctrl, Alt or Meta', () => {
    const player = shortcutGroups('player').find((t) => t.title === 'Playback')!;
    expect(matchShortcut(player, press('Space'))).not.toBeNull();
    expect(matchShortcut(player, press('Space', { ctrl: true }))).toBeNull();
    expect(matchShortcut(player, press('KeyH', { alt: true }))).toBeNull();
  });
});

describe('the list and the active preset', () => {
  it('shows the current preset’s table and its keys', () => {
    const title = () => shortcutGroups('player').find((t) => t.title.startsWith('Timeline'))?.title;
    expect(title()).toBe('Timeline (Premiere)');
    expect(shortcutLabel('studio.link')).toBe('Ctrl+L');
    setTimelineKeymap('resolve');
    expect(title()).toBe('Timeline (DaVinci Resolve)');
    expect(shortcutLabel('studio.link')).toBe('Ctrl+Alt+L');
    expect(shortcutLabel('studio.ungroup')).toBe('Ctrl+Alt+Shift+G');
  });

  it('is on the player screen only', () => {
    expect(shortcutGroups('library').some((t) => t.title.startsWith('Timeline'))).toBe(false);
  });

  it('writes chords with Ctrl, Alt and Shift in that order', () => {
    expect(chordLabel({ code: 'KeyG', shift: true, ctrl: true, alt: true })).toBe(
      'Ctrl+Alt+Shift+G',
    );
    expect(chordLabel({ code: 'Backslash', shift: false, ctrl: true })).toBe('Ctrl+\\');
  });
});

describe('overrides on a preset', () => {
  const chord = (code: string, extra: Partial<KeyChord> = {}): KeyChord => ({
    code,
    shift: false,
    ...extra,
  });

  it('replace the key of one row and keep the preset’s other keys', () => {
    setShortcutOverrides({ 'studio.snap': chord('KeyQ') });
    expect(matchShortcut(timelineShortcuts('premiere'), press('KeyQ'))?.action).toEqual({
      type: 'snap',
    });
    expect(matchShortcut(timelineShortcuts('premiere'), press('KeyS'))).toBeNull();
    expect(actionOf('premiere', press('KeyK', { ctrl: true }))).toEqual({ type: 'split' });
  });

  it('can have Ctrl and Alt', () => {
    setShortcutOverrides({ 'studio.snap': chord('KeyQ', { ctrl: true, alt: true }) });
    expect(actionOf('premiere', press('KeyQ', { ctrl: true, alt: true }))).toEqual({
      type: 'snap',
    });
    expect(actionOf('premiere', press('KeyQ', { ctrl: true }))).toBeUndefined();
  });

  it('a row with two keys is left with the one chosen', () => {
    const table = applyShortcutOverrides(timelineShortcuts('resolve'), {
      'studio.split': chord('KeyQ'),
    });
    const row = table.rows.find((r) => r.id === 'studio.split')!;
    expect(row.bindings).toHaveLength(1);
    expect(row.scope).toBe('timeline');
  });

  it('are stored and read back with their modifiers, which only studio.* rows keep', () => {
    const stored = parseShortcutPrefs({
      'studio.link': { code: 'KeyQ', shift: false, ctrl: true, alt: true },
      'studio.snap': { code: 'KeyQ', shift: false, ctrl: 'yes' },
      'player.toggleHud': { code: 'KeyJ', shift: false, ctrl: true },
      'studio.bad id': { code: 'KeyQ', shift: false },
    });
    expect(stored).toEqual({
      'studio.link': { code: 'KeyQ', shift: false, ctrl: true, alt: true },
      'studio.snap': { code: 'KeyQ', shift: false },
      'player.toggleHud': { code: 'KeyJ', shift: false },
    });
  });

  it('ignore ids of the old studio actions that no longer exist', () => {
    const stored = parseShortcutPrefs({ 'studio.gone': chord('KeyQ') });
    setShortcutOverrides(stored);
    expect(shortcutEntries(stored)).toEqual(shortcutEntries({}));
  });
});

describe('clashes and refusals', () => {
  const chord = (code: string, extra: Partial<KeyChord> = {}): KeyChord => ({
    code,
    shift: false,
    ...extra,
  });
  const ids = (id: string, key: KeyChord) => chordConflicts(id, key, {}).map((e) => e.id);

  it('are found among the timeline rows, with Ctrl and Alt telling chords apart', () => {
    expect(ids('studio.snap', chord('KeyV'))).toEqual(['studio.selectTool']);
    expect(ids('studio.snap', chord('KeyK', { ctrl: true }))).toEqual(['studio.split']);
    expect(ids('studio.snap', chord('KeyK', { ctrl: true, alt: true }))).toEqual([]);
  });

  it('do not reach the player’s or the monitor’s keys, which have another scope', () => {
    // Space, the arrows and the player's H are other rows' keys; the timeline's ← still is its own.
    expect(ids('studio.snap', chord('ArrowLeft'))).toEqual(['studio.frameBack']);
    expect(ids('studio.snap', chord('Digit1'))).toEqual([]);
  });

  it('are found with the keys that work everywhere', () => {
    expect(ids('studio.snap', chord('F1'))).toEqual(['common.shortcuts']);
  });

  it('swap exchanges two timeline keys', () => {
    const next = rebindShortcut({}, 'studio.snap', chord('KeyV'), 'swap');
    expect(next).toEqual({ 'studio.snap': chord('KeyV'), 'studio.selectTool': chord('KeyS') });
  });

  it('refuse Ctrl and Alt for rows outside the timeline', () => {
    expect(shortcutKeyRefusal('player.toggleHud', chord('KeyJ', { ctrl: true }))).not.toBeNull();
    expect(shortcutKeyRefusal('library.search', chord('KeyJ', { alt: true }))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('KeyJ', { ctrl: true }))).toBeNull();
  });

  it('refuse the program’s own keys, undo and redo, Tab and the window’s keys', () => {
    expect(shortcutKeyRefusal('studio.snap', chord('KeyE'))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('KeyH'))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('KeyP'))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('Space'))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('KeyZ', { ctrl: true }))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('KeyY', { ctrl: true }))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('Tab'))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.snap', chord('F12'))).not.toBeNull();
    // Shift+E is the Premiere key for enabling.
    expect(shortcutKeyRefusal('studio.toggleEnabled', chord('KeyE', {}))).not.toBeNull();
    expect(shortcutKeyRefusal('studio.toggleEnabled', { code: 'KeyE', shift: true })).toBeNull();
  });
});
