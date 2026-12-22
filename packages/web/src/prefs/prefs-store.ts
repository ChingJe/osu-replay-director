/**
 * The prefs in memory, and how they are kept: read from the main process once at start (before
 * anything is drawn), written back a moment after they change (the portable half to the library
 * folder, the other to the application's settings folder, see `prefs-split.ts`). Only a half
 * that changed is written. A write that fails is told and tried again with the next change; the
 * prefs in memory are kept. The page's storage holds nothing.
 *
 * Also kept with the portable settings: the built-in or saved layout preset new projects start from,
 * and whether applying a layout preset to a project makes it that one.
 */

import type { SettingsObject, StoredSettings } from '@ord/core';
import { call } from '../ipc.ts';
import { problemOfFailedWrite, setSaveProblem, savesHeld } from '../save-problems.ts';
import { DEFAULT_PREFS, parsePrefs } from './prefs.ts';
import type { Prefs } from './prefs.ts';
import { changedHalves, joinPrefs, splitPrefs } from './prefs-split.ts';

/** The built-in or saved layout preset new projects start from: its `layoutPresetId` and, to name it, its name. */
export interface SelectedLayoutPreset {
  readonly id: string;
  readonly name: string;
}

/** The key of the portable settings the chosen layout preset is kept under. */
const SELECTED_KEY = 'selectedLayoutPreset';

/**
 * The key of the portable settings that says whether applying a layout preset to a project makes
 * it the one new projects start from. Written only when it is off (the default is on).
 */
const FOLLOW_KEY = 'followAppliedLayoutPreset';

/** How long after a change the prefs are written (a run of changes is written once). */
const WRITE_DELAY_MS = 400;

let current: Prefs = DEFAULT_PREFS;
let selected: SelectedLayoutPreset | null = null;
let followsApplied = true;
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
/** The page that listens for `pagehide` (there is one in the app; tests make several). */
let listeningOn: unknown = null;

/** The choice stored as `value`; null when it is not one. */
function readSelected(value: unknown): SelectedLayoutPreset | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, name } = value as Record<string, unknown>;
  return typeof id === 'string' && id !== '' && typeof name === 'string' ? { id, name } : null;
}

/** The switch stored as `value`: on unless it is stored as false (a file of a version without it has none). */
function readFollows(value: unknown): boolean {
  return value !== false;
}

/** The prefs now. */
export function loadPrefs(): Prefs {
  return current;
}

/** How dark the player's background is in the settings now, 0–1. */
export function playerBackgroundDim(): number {
  return current.playback.backgroundDim / 100;
}

/** Keeps `next` and writes it a moment later. */
export function savePrefs(next: Prefs): void {
  current = next;
  scheduleWrite();
}

/** The built-in or saved layout preset new projects start from; null (the default look) when none was chosen. */
export function selectedLayoutPreset(): SelectedLayoutPreset | null {
  return selected;
}

/** Forgets the layout preset chosen, so that new projects start from the default look again. */
export function forgetLayoutPreset(): void {
  setSelected(null);
}

/**
 * Makes `choice` the layout preset new projects start from (the settings' list does, whatever the
 * switch says): the projects made from now on start from it, as it is in the library then.
 */
export function rememberLayoutPreset(choice: SelectedLayoutPreset): void {
  setSelected(choice);
}

/** Whether applying a layout preset to a project makes it the one new projects start from. */
export function followsAppliedLayoutPreset(): boolean {
  return followsApplied;
}

/** Sets whether applying a layout preset makes it the one new projects start from. */
export function setFollowsAppliedLayoutPreset(on: boolean): void {
  followsApplied = on;
  scheduleWrite();
}

/**
 * A layout preset was applied to a project as a whole: it becomes the one new projects start from
 * when the switch is on, and nothing changes when it is off. Saving a layout preset, and the
 * other ways of changing a project, never come here.
 */
export function rememberAppliedLayoutPreset(choice: SelectedLayoutPreset): void {
  if (followsApplied) setSelected(choice);
}

function setSelected(next: SelectedLayoutPreset | null): void {
  selected = next;
  scheduleWrite();
  tellStartChanged();
}

const startListeners = new Set<() => void>();

function tellStartChanged(): void {
  for (const listener of [...startListeners]) listener();
}

/**
 * Calls `listener` whenever the layout preset new projects start from changes (a layout preset
 * applied, the settings' list, settings read or imported). Returns the function that stops it.
 */
export function onStartLayoutPresetChanged(listener: () => void): () => void {
  startListeners.add(listener);
  return () => startListeners.delete(listener);
}

function scheduleWrite(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void flushPrefs(), WRITE_DELAY_MS);
}

/**
 * The portable settings as they are written to the library folder (and to an exported file):
 * the values the user changed, with the layout preset new projects start from.
 */
export function portableSettings(): SettingsObject {
  const { portable } = changedHalves(current);
  return {
    ...portable,
    ...(selected === null ? {} : { [SELECTED_KEY]: selected }),
    ...(followsApplied ? {} : { [FOLLOW_KEY]: false }),
  };
}

/**
 * The prefs with the portable settings `imported` (from a settings file) in place of the
 * portable half; the settings of this computer stay. The layout preset new projects start from, and
 * whether applying one changes it, are taken too. Kept once the caller saves the prefs it gets.
 */
export function importPortableSettings(imported: SettingsObject): Prefs {
  selected = readSelected(imported[SELECTED_KEY]);
  followsApplied = readFollows(imported[FOLLOW_KEY]);
  scheduleWrite();
  tellStartChanged();
  return parsePrefs(joinPrefs(imported, splitPrefs(current).machine));
}

/** The text of each half as it would be written. */
function halves(): { portable: string; machine: string } {
  return {
    portable: JSON.stringify(portableSettings()),
    machine: JSON.stringify(changedHalves(current).machine),
  };
}

async function writeChanged(): Promise<void> {
  // Without the desktop app (a plain browser) nothing is kept.
  if (typeof window === 'undefined' || !window.ord || blocked || savesHeld()) return;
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
    setSaveProblem('prefs', null);
  } catch (error) {
    // The prefs stay in memory; the next change writes them again. Shown for as long as they are
    // not written.
    setSaveProblem('prefs', problemOfFailedWrite('The settings', error));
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
      setSaveProblem('prefs-read', {
        short: 'Settings not loaded — changes will not be saved.',
        detail: `The settings could not be read (${error instanceof Error ? error.message : 'unknown error'}). The defaults are used, and nothing is written over the stored settings until the page is loaded again.`,
      });
    }
    return ['The settings could not be read; the defaults are used and nothing is saved.'];
  }
  blocked = false;
  setSaveProblem('prefs-read', null);
  current = parsePrefs(joinPrefs(stored.portable, stored.machine));
  selected = readSelected(stored.portable?.[SELECTED_KEY]);
  followsApplied = readFollows(stored.portable?.[FOLLOW_KEY]);
  tellStartChanged();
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
