/**
 * The prefs in memory, and how they are kept: read from the main process once at start (before
 * anything is drawn), written back a moment after they change (the portable half to the library
 * folder, the other to the application's settings folder, see `prefs-split.ts`). Only a half
 * that changed is written. A write that fails is told and tried again with the next change; the
 * prefs in memory are kept. The page's storage holds nothing.
 *
 * Also kept with the portable settings: the preset or style profile new projects start from.
 */

import type { SettingsObject, StoredSettings } from '@ord/core';
import { call } from './ipc.ts';
import { problemOfFailedWrite, setSaveProblem } from './save-problems.ts';
import { DEFAULT_PREFS, parsePrefs } from './prefs.ts';
import type { Prefs } from './prefs.ts';
import { joinPrefs, splitPrefs } from './prefs-split.ts';

/** The preset or style profile the user chose last: its `presetId` and, to name it, its name. */
export interface SelectedPreset {
  readonly id: string;
  readonly name: string;
}

/** The key of the portable settings the chosen preset is kept under. */
const SELECTED_KEY = 'selectedPreset';

/** How long after a change the prefs are written (a run of changes is written once). */
const WRITE_DELAY_MS = 400;

let current: Prefs = DEFAULT_PREFS;
let selected: SelectedPreset | null = null;
/** The text last written (or read) of each half, so that an unchanged half is not written. */
const written = { portable: '', machine: '' };
let timer: ReturnType<typeof setTimeout> | undefined;
/** The writes in order, so that a flush waits for those under way. */
let writing: Promise<void> = Promise.resolve();
/**
 * The settings could not be read: what the page holds is the defaults, which writing would put in
 * place of the stored settings, so nothing is written until the page loads again.
 */
let blocked = false;
let failing = false;
/** The page that listens for `pagehide` (there is one in the app; tests make several). */
let listeningOn: unknown = null;
let reportError: (message: string) => void = (message) => console.error(message);

/** The choice stored as `value`; null when it is not one. */
function readSelected(value: unknown): SelectedPreset | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, name } = value as Record<string, unknown>;
  return typeof id === 'string' && id !== '' && typeof name === 'string' ? { id, name } : null;
}

/** The prefs now. */
export function loadPrefs(): Prefs {
  return current;
}

/** Keeps `next` and writes it a moment later. */
export function savePrefs(next: Prefs): void {
  current = next;
  scheduleWrite();
}

/** The preset or profile new projects start from; null (the default look) when none was chosen. */
export function selectedPreset(): SelectedPreset | null {
  return selected;
}

/** Forgets the preset chosen, so that new projects start from the default look again. */
export function forgetPreset(): void {
  setSelected(null);
}

/**
 * Remembers that the user chose `choice` (applied it to a project, or saved the look as it): the
 * projects made from now on start from it, as it is in the library then.
 */
export function rememberPreset(choice: SelectedPreset): void {
  setSelected(choice);
}

function setSelected(next: SelectedPreset | null): void {
  selected = next;
  scheduleWrite();
}

function scheduleWrite(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void flushPrefs(), WRITE_DELAY_MS);
}

/** The portable settings as they are written to the library folder (and to an exported file). */
export function portableSettings(): SettingsObject {
  const { portable } = splitPrefs(current);
  return selected === null ? portable : { ...portable, [SELECTED_KEY]: selected };
}

/**
 * The prefs with the portable settings `imported` (from a settings file) in place of the
 * portable half; the settings of this computer stay. The preset new projects start from is
 * taken too. Kept once the caller saves the prefs it gets.
 */
export function importPortableSettings(imported: SettingsObject): Prefs {
  selected = readSelected(imported[SELECTED_KEY]);
  scheduleWrite();
  return parsePrefs(joinPrefs(imported, splitPrefs(current).machine));
}

/** The text of each half as it would be written. */
function halves(): { portable: string; machine: string } {
  return {
    portable: JSON.stringify(portableSettings()),
    machine: JSON.stringify(splitPrefs(current).machine),
  };
}

async function writeChanged(): Promise<void> {
  // Without the desktop app (a plain browser) nothing is kept.
  if (typeof window === 'undefined' || !window.ord || blocked) return;
  const now = halves();
  try {
    if (now.portable !== written.portable) {
      await call('settings.writePortable', { settings: JSON.parse(now.portable) });
      written.portable = now.portable;
    }
    if (now.machine !== written.machine) {
      await call('settings.writeMachine', { settings: JSON.parse(now.machine) });
      written.machine = now.machine;
    }
    failing = false;
    setSaveProblem('prefs', null);
  } catch (error) {
    // The prefs stay in memory; the next change writes them again. Told once per run of failures,
    // and shown for as long as they are not written.
    const problem = problemOfFailedWrite('The settings', error);
    setSaveProblem('prefs', problem);
    if (!failing) {
      failing = true;
      reportError(problem.short);
    }
  }
}

/** Whether the settings were not read, so that nothing is written (see `initPrefs`). */
export function prefsBlocked(): boolean {
  return blocked;
}

/** Writes what has not been written yet; resolves when it has been tried. */
export function flushPrefs(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  writing = writing.then(writeChanged);
  return writing;
}

/** Tells `report` when the prefs cannot be saved (the page shows it to the user). */
export function onPrefsSaveError(report: (message: string) => void): void {
  reportError = report;
}

/**
 * Reads the stored settings into memory; what is missing or not valid takes its default. Resolves
 * to what the user is to be told (a settings file that was damaged). Without the desktop app
 * (a plain browser), the defaults are used and nothing is kept. May be called again to read the
 * settings anew (the render window does for each job, with `peek`: it changes no file). Settings
 * that cannot be read are not replaced by the defaults: nothing is written, and the page says so.
 */
export async function initPrefs(options: { peek?: boolean } = {}): Promise<string[]> {
  if (!window.ord) return [];
  let stored: StoredSettings;
  try {
    stored = await call('settings.read', options.peek === true ? { peek: true } : {});
  } catch (error) {
    console.error('The settings could not be read:', error);
    if (options.peek !== true) {
      // The defaults must not replace what could not be read: nothing is written until a reload.
      blocked = true;
      setSaveProblem('prefs', {
        short: 'Settings not loaded — changes will not be saved.',
        detail: `The settings could not be read (${error instanceof Error ? error.message : 'unknown error'}). The defaults are used, and nothing is written over the stored settings until the page is loaded again.`,
      });
    }
    return ['The settings could not be read; the defaults are used and nothing is saved.'];
  }
  blocked = false;
  setSaveProblem('prefs', null);
  current = parsePrefs(joinPrefs(stored.portable, stored.machine));
  selected = readSelected(stored.portable?.[SELECTED_KEY]);
  const now = halves();
  // What was read is what is written: only a change makes a write (no file is made for defaults).
  written.portable = now.portable;
  written.machine = now.machine;
  if (listeningOn !== window) {
    listeningOn = window;
    window.addEventListener('pagehide', () => void flushPrefs());
  }
  return stored.notices;
}
