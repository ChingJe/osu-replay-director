/**
 * The application's settings over IPC: the `settings.*` channels of `IpcContract` (see `api.ts`).
 *
 * The page keeps its settings in two files, both written by the main process:
 * - the portable settings (the shortcuts, Auto's setup, the interface and player looks, the
 *   export defaults, ...) in `settings.json` of the library folder, so that they travel with the
 *   library;
 * - the settings of this computer (the encoder, the output folder, the volume, the library
 *   screen's filters, the panel sizes, ...) in the application's settings folder.
 *
 * The main process treats both as plain JSON objects of a limited size; what is in them is the
 * page's to read and check.
 */

import type { EmptyRequest } from './api.ts';

/** What every settings file's `format` says. */
export const SETTINGS_FORMAT = 'osu-replay-director/settings';

/** The largest settings object accepted, as JSON text, bytes. */
export const MAX_SETTINGS_BYTES = 1024 * 1024;

/** A settings object: plain JSON data. */
export type SettingsObject = Record<string, unknown>;

/** The settings as stored. A file that is missing or could not be read gives null. */
export interface StoredSettings {
  portable: SettingsObject | null;
  machine: SettingsObject | null;
  /** What the page tells the user: the files that cannot be read, so their settings are defaults. */
  notices: string[];
}

export interface SettingsChannels {
  /**
   * Both settings files, read; one that cannot be read is left as it is. `peek`: the render window
   * reads them, the writes after go by the last read without it, and a newer version's file is
   * a notice, not INVALID_ARCHIVE.
   */
  'settings.read': { request: { peek?: boolean }; response: StoredSettings };
  /**
   * Replaces the portable settings (the file in the library folder). BAD_REQUEST when it is
   * larger than {@link MAX_SETTINGS_BYTES} as JSON text.
   */
  'settings.writePortable': { request: { settings: SettingsObject }; response: null };
  /** Replaces the settings of this computer; as `settings.writePortable`. */
  'settings.writeMachine': { request: { settings: SettingsObject }; response: null };
  /**
   * Shows the save dialog and writes `settings` there as a settings file the user can take to
   * another computer. Resolves to the file's name, or null when the dialog was cancelled.
   */
  'settings.exportFile': { request: { settings: SettingsObject }; response: string | null };
  /**
   * Shows the open dialog for a settings file and reads it; the settings it holds, or null when
   * the dialog was cancelled. INVALID_ARCHIVE for a file that is not a settings file.
   */
  'settings.importFile': { request: EmptyRequest; response: SettingsObject | null };
}

/** The names of {@link SettingsChannels}; `IPC_CHANNELS` includes them. */
export const SETTINGS_IPC_CHANNELS = [
  'settings.read',
  'settings.writePortable',
  'settings.writeMachine',
  'settings.exportFile',
  'settings.importFile',
] as const satisfies readonly (keyof SettingsChannels)[];
