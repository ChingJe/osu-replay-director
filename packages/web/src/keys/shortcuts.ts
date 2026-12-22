/**
 * The keyboard shortcuts of each screen, as tables. One table serves both the
 * key handling (`matchShortcut` gives the action of a key press) and the
 * shortcut list shown with F1, so that the list cannot drift from what the
 * keys actually do.
 *
 * Keys are matched by `KeyboardEvent.code`, the physical key, so that they
 * stay where they are on any keyboard layout. A chord has Ctrl and Alt only in the
 * timeline's table; everywhere else those combinations stay the system's.
 *
 * A row with a single key has an `id` (`<screen>.<action>`) and can be given
 * another key in the settings. The rebound keys are set once for the page
 * (`setShortcutOverrides`); `matchShortcut` and `shortcutGroups` apply them,
 * so the key handling and the list both follow the user's keys.
 */

import { controlUsesKey } from './control-keys.ts';
import { DEFAULT_KEYMAP, timelineShortcuts } from './timeline-keys.ts';
import type { KeymapPreset, TimelineAction } from './timeline-keys.ts';

/**
 * Which screen a shortcut or a help topic belongs to; `common` is everywhere. The settings
 * screen has help topics but no shortcuts of its own.
 */
export type HelpScreen = 'library' | 'player' | 'settings' | 'common';

/** One key, with or without Shift, Ctrl and Alt. */
export interface KeyChord {
  /** `KeyboardEvent.code` of the key. */
  readonly code: string;
  /** Whether Shift must be held (true) or must not be (false); null for either. */
  readonly shift: boolean | null;
  /** Whether Ctrl must be held; absent: must not be. */
  readonly ctrl?: boolean;
  /** Whether Alt must be held; absent: must not be. */
  readonly alt?: boolean;
}

/**
 * Where a row's key works inside a screen. A row without a scope works on the whole screen;
 * a `timeline` row only while the timeline has the focus, so it can share its key with a row
 * of another scope (the arrows step a frame there and move a selection elsewhere). A
 * `volumeDisplay` row works only while the volume display shows (and not in the studio), which
 * takes the key first; it clashes with no other row.
 */
export type KeyScope = 'timeline' | 'volumeDisplay';

/** A key bound to an action. */
export interface ShortcutBinding<A> {
  readonly chord: KeyChord;
  readonly action: A;
}

/** One line of the shortcut list: one or more related keys and what they do. */
export interface ShortcutRow<A> {
  readonly bindings: readonly ShortcutBinding<A>[];
  /**
   * `<screen>.<action>` for a row whose single key the user can rebind (`ShortcutPrefs`);
   * absent for rows of several keys, for Esc, which always closes or goes back, and for F11,
   * which is the window's.
   */
  readonly id?: string;
  /** What the keys do, e.g. "1 s back / on". */
  readonly text: string;
  /** How the keys are written when listing each one would be too long (e.g. "1 – 6"). */
  readonly label?: string;
  /** Where the keys work in the screen; absent: everywhere in it. */
  readonly scope?: KeyScope;
}

/** The shortcuts of one screen. */
export interface ShortcutTable<A> {
  readonly screen: HelpScreen;
  /** The heading of the group in the shortcut list. */
  readonly title: string;
  readonly rows: readonly ShortcutRow<A>[];
}

/** What `matchShortcut` needs of a `KeyboardEvent`. */
export interface KeyPress {
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Shortcuts that work on every screen. `fullScreen` (F11) is the window's: the desktop app's
 * main process takes the key before the page sees it, so the row is only listed.
 */
export type CommonAction =
  | 'shortcuts'
  | 'close'
  | 'fullScreen'
  | 'volumeUp'
  | 'volumeDown'
  | 'volumePrevious'
  | 'volumeNext'
  | 'volumeMute';

/** Shortcuts of the library screen. */
export type LibraryAction =
  'play' | 'next' | 'previous' | 'nextSet' | 'previousSet' | 'search' | 'delete' | 'musicPreview';

/** What a key does in the player. */
export type PlayerAction =
  | { readonly type: 'playPause' }
  | { readonly type: 'jump'; readonly ms: number }
  | { readonly type: 'frame'; readonly frames: 1 | -1 }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'toggleHud' }
  | { readonly type: 'marker'; readonly direction: 1 | -1 }
  | { readonly type: 'back' };

const key = (code: string, shift: boolean | null = false): KeyChord => ({ code, shift });

/** An Alt chord (the volume keys). */
const alt = (code: string): KeyChord => ({ code, shift: false, alt: true });

const bind = <A>(chord: KeyChord, action: A): ShortcutBinding<A> => ({ chord, action });

/**
 * F1 opens the shortcut list; Esc closes whatever is open on top (a popover, the manual, a
 * dialog); F11 puts the window in full screen (it belongs to the window, so it cannot change).
 * The volume keys (Alt with the arrows, Ctrl+F4) are the volume display's; they are fixed too.
 */
export const COMMON_SHORTCUTS: ShortcutTable<CommonAction> = {
  screen: 'common',
  title: 'Everywhere',
  rows: [
    {
      id: 'common.shortcuts',
      bindings: [bind(key('F1'), 'shortcuts')],
      text: 'Keyboard shortcuts (this list)',
    },
    {
      // With or without Shift: Shift+Esc must not fall through to the screen (the player's
      // Esc, with either, leaves it).
      bindings: [bind(key('Escape', null), 'close')],
      text: 'Close a popover, the manual or a dialog',
    },
    {
      bindings: [bind(key('F11'), 'fullScreen')],
      text: 'Fullscreen on / off (also the fullscreen button of the playback screen)',
    },
    {
      bindings: [bind(alt('ArrowUp'), 'volumeUp'), bind(alt('ArrowDown'), 'volumeDown')],
      text: 'Volume up / down, and show the volume display (Alt+scroll does too)',
    },
    {
      bindings: [bind(alt('ArrowLeft'), 'volumePrevious'), bind(alt('ArrowRight'), 'volumeNext')],
      text: 'Pick Master, Music or Effects in the volume display (while it shows)',
      scope: 'volumeDisplay',
    },
    {
      bindings: [bind({ code: 'F4', shift: false, ctrl: true }, 'volumeMute')],
      text: 'Mute / unmute (Master; Listen in the studio)',
    },
  ],
};

/**
 * The keys of the library screen. ↑ / ↓ go through the listed difficulties (on into the next
 * set) and the replays table's rows; ← / → go from set to set.
 */
export const LIBRARY_SHORTCUTS: ShortcutTable<LibraryAction> = {
  screen: 'library',
  title: 'Library',
  rows: [
    {
      id: 'library.search',
      bindings: [bind(key('Slash'), 'search')],
      text: 'Search (also Ctrl+F)',
    },
    {
      bindings: [bind(key('ArrowUp'), 'previous'), bind(key('ArrowDown'), 'next')],
      text: 'Previous / next difficulty or replay',
    },
    {
      bindings: [bind(key('ArrowLeft'), 'previousSet'), bind(key('ArrowRight'), 'nextSet')],
      text: 'Previous / next beatmap set',
    },
    {
      bindings: [bind(key('Enter'), 'play'), bind(key('NumpadEnter'), 'play')],
      text: 'Play the selected difficulty with Auto, or the selected replay',
      label: 'Enter',
    },
    {
      id: 'library.musicPreview',
      bindings: [bind(key('F3'), 'musicPreview')],
      text: 'Music preview on / off',
    },
    {
      id: 'library.delete',
      bindings: [bind(key('Delete'), 'delete')],
      text: 'Delete the selected imported replay or set, or the selected projects',
    },
  ],
};

/** The jump of the arrow keys alone, in ms. */
const SHORT_JUMP_MS = 1000;
/** The jump of Shift + arrow keys and of the player's seek buttons, in ms. */
export const LONG_JUMP_MS = 5000;
/** The playback speeds offered, in order; the keys 1 to 6 choose them. */
export const PLAYBACK_SPEEDS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.5, 2];

/** The player's keys; `playerKey` in the player is `matchShortcut` on this table. */
export const PLAYER_SHORTCUTS: ShortcutTable<PlayerAction> = {
  screen: 'player',
  title: 'Playback',
  rows: [
    {
      id: 'player.playPause',
      bindings: [bind(key('Space'), { type: 'playPause' })],
      text: 'Play / pause',
    },
    {
      bindings: [
        bind(key('ArrowLeft'), { type: 'jump', ms: -SHORT_JUMP_MS }),
        bind(key('ArrowRight'), { type: 'jump', ms: SHORT_JUMP_MS }),
      ],
      text: '1 s back / on',
    },
    {
      bindings: [
        bind(key('ArrowLeft', true), { type: 'jump', ms: -LONG_JUMP_MS }),
        bind(key('ArrowRight', true), { type: 'jump', ms: LONG_JUMP_MS }),
      ],
      text: '5 s back / on',
    },
    {
      bindings: [
        bind(key('Comma'), { type: 'frame', frames: -1 }),
        bind(key('Period'), { type: 'frame', frames: 1 }),
      ],
      text: 'One frame back / on (while paused)',
    },
    {
      bindings: PLAYBACK_SPEEDS.map((speed, i) =>
        bind(key(`Digit${i + 1}`), { type: 'speed', speed }),
      ),
      text: `Preview speed: ${PLAYBACK_SPEEDS.map((speed) => `${speed}×`).join(', ')}`,
      label: `1 – ${PLAYBACK_SPEEDS.length}`,
    },
    {
      id: 'player.toggleHud',
      bindings: [bind(key('KeyH'), { type: 'toggleHud' })],
      text: 'Hide or show the HUD',
    },
    {
      bindings: [
        bind(key('KeyN'), { type: 'marker', direction: 1 }),
        bind(key('KeyN', true), { type: 'marker', direction: -1 }),
      ],
      text: 'Next / previous timeline marker of the kinds shown',
    },
    {
      bindings: [bind(key('Escape', null), { type: 'back' })],
      text: 'Back to the library (not in the studio; it never leaves fullscreen)',
    },
  ],
};

/**
 * Whether `event` is the auto-repeat of the play/pause key (whichever key it has now): held
 * down, it must not toggle the playback over and over.
 */
export function isRepeatedPlayPause(event: KeyPress & { readonly repeat: boolean }): boolean {
  return event.repeat && matchShortcut(PLAYER_SHORTCUTS, event)?.action.type === 'playPause';
}

/** Rebound keys by row id (the prefs' `ShortcutPrefs`). */
export type ShortcutOverrides = Readonly<Record<string, KeyChord>>;

/** The keys the user rebound, applied by `matchShortcut` and `shortcutGroups`. */
let overrides: ShortcutOverrides = {};
/** The tables with `overrides` applied, made once per table until the overrides change. */
let applied = new WeakMap<ShortcutTable<unknown>, ShortcutTable<unknown>>();

/** Sets the rebound keys for the whole page (from the prefs, at start and on every change). */
export function setShortcutOverrides(next: ShortcutOverrides): void {
  overrides = next;
  applied = new WeakMap();
}

/** The function keys F1–F24, which type nothing and no control acts on. */
function isFunctionKey(code: string): boolean {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(code);
}

/**
 * The keys the window itself takes before the page sees them (the desktop app's main process):
 * F11 toggles full screen, and F12 opens the developer tools when they are on (`--devtools`).
 */
const WINDOW_KEYS: ReadonlySet<string> = new Set(['F11', 'F12']);

/**
 * Why row `id` cannot have `chord`, or null when it can. Tab moves the focus and F11/F12 belong
 * to the window, so no row takes them. The shortcut list (`common.shortcuts`) works everywhere,
 * even while typing in a field, so it takes only a function key, which types nothing.
 */
export function shortcutKeyRefusal(id: string, chord: KeyChord): string | null {
  if (chord.code === 'Tab') return 'Tab moves the focus; choose another key.';
  if (WINDOW_KEYS.has(chord.code)) {
    return 'F11 (full screen) and F12 (developer tools) belong to the window; choose another key.';
  }
  if (isVolumeKey(chord)) return 'This key changes the volume everywhere; choose another key.';
  if (id.startsWith('studio.')) return timelineKeyRefusal(chord);
  if (chord.ctrl === true || chord.alt === true) {
    return 'Keys with Ctrl, Alt or Meta work only for the timeline; choose another key.';
  }
  if (id === 'common.shortcuts' && !isFunctionKey(chord.code)) {
    return 'The shortcut list works everywhere, even while typing; choose a function key (F1–F10).';
  }
  return null;
}

/** The keys of the volume display that no row can take (Alt+←/→ are also the timeline's nudge). */
function isVolumeKey(chord: KeyChord): boolean {
  if (chord.ctrl === true && chord.code === 'F4') return true;
  return chord.alt === true && (chord.code === 'ArrowUp' || chord.code === 'ArrowDown');
}

/**
 * Why a timeline row cannot have `chord`: Ctrl+Z and Ctrl+Y belong to undo and redo, and E, H, P
 * and Space are keys of the whole program.
 */
function timelineKeyRefusal(chord: KeyChord): string | null {
  const plain = chord.ctrl !== true && chord.alt !== true && chord.shift !== true;
  if (chord.ctrl === true && (chord.code === 'KeyZ' || chord.code === 'KeyY')) {
    return 'Ctrl+Z and Ctrl+Y undo and redo; choose another key.';
  }
  if (plain && ['KeyE', 'KeyH', 'KeyP', 'Space'].includes(chord.code)) {
    return 'E, H, P and Space are used everywhere in the program; choose another key.';
  }
  return null;
}

/**
 * The common action of `event` on `target`: the shortcut list's key is left to a field, slider or
 * button that acts on it itself (only a function key is never theirs), so that it cannot
 * swallow a typed character. Esc ('close') always matches.
 */
export function matchCommonShortcut(
  event: KeyPress & { readonly key: string },
  target: Element | null,
): CommonAction | undefined {
  const action = matchShortcut(COMMON_SHORTCUTS, event)?.action;
  if (action === 'shortcuts' && !isFunctionKey(event.code) && controlUsesKey(target, event.key)) {
    return undefined;
  }
  return action;
}

/**
 * `table` with the rebound keys of `keys` in place of the defaults: a row with an `id` that
 * `keys` lists gets that key (with the row's action); every other row is kept as it is.
 */
export function applyShortcutOverrides<A>(
  table: ShortcutTable<A>,
  keys: ShortcutOverrides,
): ShortcutTable<A> {
  if (!table.rows.some((row) => row.id !== undefined && keys[row.id] !== undefined)) return table;
  return {
    ...table,
    rows: table.rows.map((row) => {
      const chord = row.id === undefined ? undefined : keys[row.id];
      const binding = row.bindings[0];
      // A key the row may not have (saved before the rule, or edited by hand) is ignored.
      if (chord === undefined || binding === undefined || shortcutKeyRefusal(row.id!, chord)) {
        return row;
      }
      return { ...row, bindings: [{ chord, action: binding.action }] };
    }),
  };
}

/** The rebound keys in force (the object last given to `setShortcutOverrides`). */
export function currentShortcutOverrides(): ShortcutOverrides {
  return overrides;
}

/** `table` with the page's rebound keys applied. */
function activeShortcuts<A>(table: ShortcutTable<A>): ShortcutTable<A> {
  let result = applied.get(table);
  if (result === undefined) {
    result = applyShortcutOverrides(table, overrides);
    applied.set(table, result);
  }
  return result as ShortcutTable<A>;
}

/**
 * The binding of `press` in `table` with the user's rebound keys applied, null when the key is
 * none of the table's. Ctrl and Alt must be held exactly when the chord says so; a press with Meta (the Windows key) held matches nothing. When two
 * rows have the same key (the user kept both), the first row reacts.
 */
export function matchShortcut<A>(
  table: ShortcutTable<A>,
  press: KeyPress,
): ShortcutBinding<A> | null {
  if (press.metaKey) return null;
  const ctrl = press.ctrlKey;
  for (const row of activeShortcuts(table).rows) {
    for (const binding of row.bindings) {
      const { code, shift } = binding.chord;
      if (
        code === press.code &&
        (shift === null || shift === press.shiftKey) &&
        (binding.chord.ctrl ?? false) === ctrl &&
        (binding.chord.alt ?? false) === press.altKey
      ) {
        return binding;
      }
    }
  }
  return null;
}

/** How each key code is written; letters and digits are written as themselves. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  NumpadEnter: 'Enter',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Delete: 'Del',
  Backslash: '\\',
  Equal: '+',
  Minus: '-',
};

/** A key as written in the interface: "Shift+←", "Space", "H", "F1". */
export function chordLabel(chord: KeyChord): string {
  const name =
    KEY_NAMES[chord.code] ?? chord.code.replace(/^Key(?=[A-Z]$)/, '').replace(/^Digit/, '');
  const mods = `${chord.ctrl === true ? 'Ctrl+' : ''}${chord.alt === true ? 'Alt+' : ''}`;
  return `${mods}${chord.shift === true ? 'Shift+' : ''}${name}`;
}

/** The keys of a row as written in the list, one entry per key cap: ["←", "→"]. */
export function rowLabels(row: ShortcutRow<unknown>): string[] {
  if (row.label !== undefined) return [row.label];
  return [...new Set(row.bindings.map((binding) => chordLabel(binding.chord)))];
}

/**
 * What a key does in the studio (`studioKey` in `studio/control/actions.ts` reads the keys). E works in the player at
 * any time; the others while the studio is open.
 */
export type StudioAction =
  | { readonly type: 'toggle' }
  | { readonly type: 'nudge'; readonly dx: number; readonly dy: number }
  | { readonly type: 'delete' | 'preview' }
  | { readonly type: 'undo' | 'redo' };

/** How far the arrow keys move the selected element, reference pixels (Shift: 10 times). */
const NUDGE_PX = 1;

const nudge = (dx: number, dy: number): StudioAction => ({ type: 'nudge', dx, dy });

/**
 * The studio's keys. The arrows move the selected clips while the monitor has the focus; anywhere
 * else in the studio they are the timeline's (a frame, an edit point), never the player's
 * jumps; undo and redo use Ctrl, which the tables leave out:
 * `studioKey` matches them on its own. The timeline's own keys are in `timeline-keys.ts`.
 */
export const STUDIO_SHORTCUTS: ShortcutTable<StudioAction> = {
  screen: 'player',
  title: 'Edit video',
  rows: [
    {
      id: 'player.studio',
      bindings: [bind(key('KeyE'), { type: 'toggle' })],
      text: 'Edit video on / off (back to the playback view)',
    },
    {
      bindings: [
        bind(key('ArrowLeft'), nudge(-NUDGE_PX, 0)),
        bind(key('ArrowRight'), nudge(NUDGE_PX, 0)),
        bind(key('ArrowUp'), nudge(0, -NUDGE_PX)),
        bind(key('ArrowDown'), nudge(0, NUDGE_PX)),
      ],
      text: 'Move the selected clips by 1 px (while the monitor has the focus)',
      label: '← ↑ → ↓',
    },
    {
      bindings: [
        bind(key('ArrowLeft', true), nudge(-10 * NUDGE_PX, 0)),
        bind(key('ArrowRight', true), nudge(10 * NUDGE_PX, 0)),
        bind(key('ArrowUp', true), nudge(0, -10 * NUDGE_PX)),
        bind(key('ArrowDown', true), nudge(0, 10 * NUDGE_PX)),
      ],
      text: 'Move the selected clips by 10 px (while the monitor has the focus)',
      label: 'Shift+arrows',
    },
    {
      bindings: [
        bind(key('Delete'), { type: 'delete' }),
        bind(key('Backspace'), { type: 'delete' }),
      ],
      text: 'Delete the selected element (hide a built-in one)',
      label: 'Del',
    },
    {
      id: 'player.preview',
      bindings: [bind(key('KeyP'), { type: 'preview' })],
      text: 'Preview the whole video',
    },
  ],
};

/** The timeline's key preset in force (the settings' choice, see `setTimelineKeymap`). */
let timelineKeymap: KeymapPreset = DEFAULT_KEYMAP;

/**
 * The timeline action of a key press and whether Alt is held as the edit's modifier (only the
 * linked side), or null. Alt is part of the key when a row's chord says so (Premiere's Alt+←
 * nudges); else it asks that the edit leave the link's other side alone.
 */
export function matchTimelineKey(
  press: KeyPress,
): { action: TimelineAction; alone: boolean } | null {
  const table = timelineShortcuts(timelineKeymap);
  const exact = matchShortcut(table, press);
  if (exact !== null) return { action: exact.action, alone: false };
  if (!press.altKey) return null;
  const without = matchShortcut(table, { ...press, altKey: false });
  return without === null ? null : { action: without.action, alone: true };
}

/** Sets the timeline's key preset for the whole page (from the prefs, at start and on change). */
export function setTimelineKeymap(preset: KeymapPreset): void {
  timelineKeymap = preset;
}

/** The timeline's key preset in force. */
export function currentTimelineKeymap(): KeymapPreset {
  return timelineKeymap;
}

/** Every screen's table, in the order of the full list (the timeline's has the preset's keys). */
function allTables(): readonly ShortcutTable<unknown>[] {
  return [
    PLAYER_SHORTCUTS,
    STUDIO_SHORTCUTS,
    timelineShortcuts(timelineKeymap) as ShortcutTable<unknown>,
    LIBRARY_SHORTCUTS,
    COMMON_SHORTCUTS,
  ];
}

/**
 * The groups of the shortcut list, with the rebound keys. Opened from a screen
 * (`screen` given): that screen's keys, then the ones that work everywhere.
 * Opened from the manual (`screen` null): every screen's.
 */
export function shortcutGroups(screen: HelpScreen | null): readonly ShortcutTable<unknown>[] {
  const tables =
    screen === null || screen === 'common'
      ? allTables()
      : allTables().filter((table) => table.screen === screen || table.screen === 'common');
  return tables.map((table) => activeShortcuts(table));
}

/** Every screen's table with the default keys of the current preset, in the full list's order. */
export function defaultShortcutTables(): readonly ShortcutTable<unknown>[] {
  return allTables();
}

/** The key of the row `id` as written in the interface, with the rebound keys ("F1"). */
export function shortcutLabel(id: string): string {
  for (const table of allTables()) {
    const row = activeShortcuts(table).rows.find((candidate) => candidate.id === id);
    if (row) return rowLabels(row).join(' / ');
  }
  throw new Error(`No shortcut row "${id}".`);
}
