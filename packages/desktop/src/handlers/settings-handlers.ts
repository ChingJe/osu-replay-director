/**
 * The `settings.*` channels: the settings store answers them; the main process adds the open and
 * save dialogs for taking the portable settings to another computer.
 */
import path from 'node:path';
import type { SettingsChannels } from '@ord/core';
import type { SettingsStore } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { withExtension } from '../files/save-files.ts';
import type { SaveDialogOptions } from '../files/save-files.ts';

/** The extension of a settings file the user takes along. */
export const SETTINGS_FILE_EXTENSION = '.ordsettings';

export interface SettingsHandlerContext {
  settings: Pick<SettingsStore, 'read' | 'write' | 'exportTo' | 'importFrom'>;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions, purpose: DialogPurpose): Promise<string | null>;
}

const SETTINGS_FILTER = { name: 'Settings', extensions: [SETTINGS_FILE_EXTENSION.slice(1)] };

export const SETTINGS_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Import settings',
  properties: ['openFile'],
  filters: [SETTINGS_FILTER, { name: 'All files', extensions: ['*'] }],
};

export function createSettingsHandlers(
  context: SettingsHandlerContext,
): Pick<IpcHandlers, keyof SettingsChannels> {
  const { settings } = context;
  return {
    'settings.read': ({ peek }) => settings.read(peek === true),
    'settings.writePortable': async ({ settings: value }) => {
      await settings.write('portable', value);
      return null;
    },
    'settings.writeMachine': async ({ settings: value }) => {
      await settings.write('machine', value);
      return null;
    },
    'settings.exportFile': async ({ settings: value }) => {
      const chosen = await context.showSaveDialog(
        {
          title: 'Export settings',
          defaultPath: `osu-replay-director-settings${SETTINGS_FILE_EXTENSION}`,
          filters: [SETTINGS_FILTER],
          properties: ['showOverwriteConfirmation'],
        },
        'export-settings',
      );
      if (chosen === null) return null;
      const file = await withExtension(chosen, SETTINGS_FILE_EXTENSION);
      await settings.exportTo(file, value);
      return path.basename(file);
    },
    'settings.importFile': async () => {
      const [file] = await context.showOpenDialog(SETTINGS_OPEN_DIALOG, 'import-settings');
      return file === undefined ? null : settings.importFrom(file);
    },
  };
}
