/**
 * The Keyboard shortcuts category: every screen's shortcut table with the user's keys. A row of
 * a single key can be rebound: click its key, press the new one (Shift may be held; Esc cancels;
 * keys with Ctrl, Alt or Meta stay the system's, except for the timeline's rows). A key another row already has on the same
 * screen offers to swap the two or keep it for both (the first row of the list then reacts); a
 * key of a row that cannot be rebound is refused. The timeline's keys come in two presets
 * (Premiere, DaVinci Resolve) chosen at the top, and only its rows take Ctrl and Alt. Changed rows can be reset one by one or all
 * together. The keys are `Prefs.shortcuts`.
 */

import { el } from '../dom.ts';
import { highlightPieces } from '../help/search.ts';
import {
  chordConflicts,
  currentConflicts,
  isBindableChord,
  rebindShortcut,
  resetShortcut,
  sameChord,
  shortcutEntries,
} from '../keys/shortcut-overrides.ts';
import type { ShortcutEntry } from '../keys/shortcut-overrides.ts';
import { chordLabel, shortcutKeyRefusal } from '../keys/shortcuts.ts';
import type { KeyChord } from '../keys/shortcuts.ts';
import { foldName } from '@ord/core';
import { icon } from '../ui/icons.ts';
import { Segmented } from '../ui/segmented.ts';
import { KEYMAP_LABELS, KEYMAP_PRESETS } from '../keys/timeline-keys.ts';
import type { KeymapPreset } from '../keys/timeline-keys.ts';
import { actionButton, note } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** Every shortcut's text and keys, for the settings' search. */
export function shortcutSearchText(): string {
  return shortcutEntries({})
    .map((entry) => `${entry.group} ${entry.text} ${entry.labels.join(' ')}`)
    .join('\n');
}

/** Ends the key listening of the row being recorded, if any. */
let stopRecording: (() => void) | null = null;

function marked(text: string, words: readonly string[]): (Node | string)[] {
  return highlightPieces(text, words).map((piece) =>
    piece.hit ? el('mark', { text: piece.text }) : piece.text,
  );
}

function quoted(entries: readonly ShortcutEntry[]): string {
  return entries.map((entry) => `“${entry.text}”`).join(' and ');
}

function setOverrides(ctx: SettingsContext, shortcuts: Readonly<Record<string, KeyChord>>): void {
  ctx.update({ shortcuts });
}

/** Starts listening for the new key of row `id`. */
function record(ctx: SettingsContext, id: string): void {
  stopRecording?.();
  const edit = ctx.shortcuts;
  edit.recording = id;
  edit.pending = null;
  edit.refused = null;
  const listening = new AbortController();
  const stop = (): void => {
    listening.abort();
    if (stopRecording === stop) stopRecording = null;
  };
  stopRecording = stop;
  ctx.signal.addEventListener('abort', stop);
  const finish = (): void => {
    stop();
    edit.recording = null;
    ctx.refreshRow('shortcuts');
  };
  window.addEventListener(
    'keydown',
    (event) => {
      // Nothing else sees the keys while one is being chosen.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.code === 'Escape') {
        finish();
        return;
      }
      const modified = event.ctrlKey || event.altKey || event.metaKey;
      if (modified && !id.startsWith('studio.')) {
        edit.refused =
          'Keys with Ctrl, Alt or Meta belong to the system; press a key with or without Shift.';
        ctx.refreshRow('shortcuts');
        return;
      }
      const chord: KeyChord = {
        code: event.code,
        shift: event.shiftKey,
        ...(event.ctrlKey ? { ctrl: true } : {}),
        ...(event.altKey ? { alt: true } : {}),
      };
      if (!isBindableChord(chord) || !/^[A-Za-z0-9]{1,32}$/.test(chord.code)) return;
      const refusal = shortcutKeyRefusal(id, chord);
      if (refusal !== null) {
        edit.refused = refusal;
        ctx.refreshRow('shortcuts');
        return;
      }
      const overrides = ctx.prefs().shortcuts;
      if (chordConflicts(id, chord, overrides).length === 0) {
        setOverrides(ctx, rebindShortcut(overrides, id, chord, 'keep'));
      } else {
        edit.pending = { id, chord };
      }
      finish();
    },
    { capture: true, signal: listening.signal },
  );
  // A press anywhere else cancels. Not in the capture phase: the settings page holds its redraw
  // for a press that began inside it only from its own capture listener on, and a row drawn
  // again before that would take away the key pressed, whose click then never comes. A press
  // whose own handler stops its pointerdown leaves the recording on.
  window.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as Element | null;
      if (!target?.closest?.(`[data-shortcut="${id}"]`)) finish();
    },
    { signal: listening.signal },
  );
  ctx.refreshRow('shortcuts');
}

/** The choice for a key that clashes: swap, keep for both, or cancel. */
function conflictBox(ctx: SettingsContext, id: string, chord: KeyChord): HTMLElement {
  const edit = ctx.shortcuts;
  const overrides = ctx.prefs().shortcuts;
  const others = chordConflicts(id, chord, overrides);
  const fixed = others.filter((entry) => entry.id === null);
  const done = (next: Readonly<Record<string, KeyChord>> | null): void => {
    edit.pending = null;
    if (next !== null) setOverrides(ctx, next);
    ctx.refreshRow('shortcuts');
  };
  const cancel = actionButton('Cancel', 'conflict-cancel', () => done(null), 'btn--ghost');
  const box = el('div', { class: 'setting-conflict', attrs: { 'data-conflict': id } }, [
    icon('triangle-alert'),
  ]);
  if (fixed.length > 0) {
    box.append(
      el('span', {
        text: `${chordLabel(chord)} is used by ${quoted(fixed)}, which cannot be changed.`,
      }),
      cancel,
    );
  } else {
    box.append(
      el('span', { text: `${chordLabel(chord)} is already used by ${quoted(others)}.` }),
      actionButton('Swap', 'conflict-swap', () =>
        done(rebindShortcut(overrides, id, chord, 'swap')),
      ),
      actionButton('Use for both', 'conflict-keep', () =>
        done(rebindShortcut(overrides, id, chord, 'keep')),
      ),
      cancel,
    );
  }
  return box;
}

function keyCell(ctx: SettingsContext, entry: ShortcutEntry, conflicting: boolean): HTMLElement {
  const edit = ctx.shortcuts;
  if (entry.id === null) {
    return el(
      'td',
      { class: 'setting-keys__key' },
      entry.labels.map((label) => el('kbd', { class: 'kbd', text: label })),
    );
  }
  const id = entry.id;
  const recording = edit.recording === id;
  // A row can have no key at all (the Resolve set has none for cutting all tracks).
  const keys = entry.labels.length === 0 ? 'No key' : entry.labels.join(' / ');
  const button = el('button', {
    class: `setting-key${recording ? ' is-recording' : ''}${conflicting ? ' is-conflict' : ''}`,
    text: recording ? 'Press a key…' : keys,
    attrs: {
      type: 'button',
      'data-shortcut-key': id,
      'aria-label': `${entry.text}: ${keys}. Change`,
    },
  });
  button.addEventListener('click', () => record(ctx, id));
  const cell = el('td', { class: 'setting-keys__key' }, [button]);
  const changed = entry.defaultChord !== null && !sameChord(entry.defaultChord, entry.chords[0]!);
  if (changed && !recording) {
    cell.append(
      el('span', { class: 'faint', text: `default ${chordLabel(entry.defaultChord!)}` }),
      actionButton(
        'Reset',
        'shortcut-reset',
        () => {
          setOverrides(ctx, resetShortcut(ctx.prefs().shortcuts, id));
          ctx.refreshRow('shortcuts');
        },
        'btn--ghost',
      ),
    );
  }
  if (recording && edit.refused !== null) {
    cell.append(el('span', { class: 'setting-keys__refused', text: edit.refused }));
  }
  if (edit.pending?.id === id) cell.append(conflictBox(ctx, id, edit.pending.chord));
  return cell;
}

/** The preset choice; switching it drops the keys rebound on the other preset's timeline. */
function keymapChoice(ctx: SettingsContext): HTMLElement {
  return new Segmented<KeymapPreset>({
    label: 'Timeline keys',
    name: 'timeline-keymap',
    options: KEYMAP_PRESETS.map((value) => ({ value, label: KEYMAP_LABELS[value] })),
    value: ctx.prefs().keymap,
    onChange: (keymap) => {
      const shortcuts = Object.fromEntries(
        Object.entries(ctx.prefs().shortcuts).filter(([id]) => !id.startsWith('studio.')),
      );
      ctx.shortcuts.pending = null;
      ctx.update({ keymap, shortcuts });
      ctx.refreshRow('shortcuts');
    },
  }).element;
}

export function shortcutsControl(ctx: SettingsContext): HTMLElement {
  const overrides = ctx.prefs().shortcuts;
  const entries = shortcutEntries(overrides);
  const conflicts = currentConflicts(overrides);
  const conflicting = new Set(conflicts.flat().map((entry) => entry.id ?? entry.text));
  const { words } = ctx;
  const matching = (entry: ShortcutEntry): boolean => {
    const text = foldName(`${entry.group} ${entry.text} ${entry.labels.join(' ')}`);
    return words.every((word) => text.includes(word));
  };
  // A search that finds single shortcuts lists those; one that found the category lists all.
  const shown = words.length > 0 && entries.some(matching) ? entries.filter(matching) : entries;
  const rows: HTMLElement[] = [];
  let group = '';
  for (const entry of shown) {
    if (entry.group !== group) {
      group = entry.group;
      rows.push(
        el('tr', { class: 'setting-keys__group' }, [
          el('th', { attrs: { colspan: '2' }, text: group }),
        ]),
      );
    }
    rows.push(
      el(
        'tr',
        {
          class: conflicting.has(entry.id ?? entry.text) ? 'is-conflict' : '',
          attrs: { 'data-shortcut': entry.id ?? '', 'data-rebindable': String(entry.id !== null) },
        },
        [
          el('td', {}, marked(entry.text, words)),
          keyCell(ctx, entry, conflicting.has(entry.id ?? entry.text)),
        ],
      ),
    );
  }
  const resetAll = actionButton('Reset all to defaults', 'shortcuts-reset-all', () => {
    ctx.shortcuts.pending = null;
    setOverrides(ctx, {});
    ctx.refreshRow('shortcuts');
  });
  // Only keys a row shows count: one saved for a shortcut that no longer exists changes nothing.
  resetAll.disabled = !entries.some(
    (entry) => entry.defaultChord !== null && !sameChord(entry.chords[0]!, entry.defaultChord),
  );
  const parts: HTMLElement[] = [];
  if (conflicts.length > 0) {
    parts.push(
      note('warning', [
        icon('triangle-alert'),
        el('span', {
          attrs: { 'data-field': 'shortcut-conflicts' },
          text: `${conflicts.map((group) => `${group[0]!.labels.join(' / ')} is used by ${quoted(group)}`).join('; ')}. Only the first in the list reacts.`,
        }),
      ]),
    );
  }
  parts.push(
    el('div', { class: 'setting-inline' }, [
      el('span', { text: 'Timeline keys' }),
      keymapChoice(ctx),
      resetAll,
    ]),
    el('p', {
      class: 'setting-note',
      text: 'Switching the preset resets the keys you changed for the timeline.',
    }),
    el('table', { class: 'setting-keys' }, [el('tbody', {}, rows)]),
  );
  return el('div', { class: 'setting-stack' }, parts);
}
