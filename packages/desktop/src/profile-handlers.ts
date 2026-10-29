/**
 * The `profiles.*` channels: the profile service answers them; the main process adds the open and
 * save dialogs, so that the page never names a file it was not given and never sees a path. A
 * profile is exported under its own name, made safe for a file name.
 */
import path from 'node:path';
import { PROFILE_FILE_EXTENSION, isReservedDeviceName, removeForbiddenCharacters } from '@ord/core';
import type { ProfileChannels } from '@ord/core';
import type { ProfileService, TrashItem } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';

/** The parts of Electron's save dialog the handlers use. */
export interface SaveDialogOptions {
  title: string;
  defaultPath: string;
  filters: Array<{ name: string; extensions: string[] }>;
}

export interface ProfileHandlerContext {
  profiles: ProfileService;
  trashItem: TrashItem;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string[]>;
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions): Promise<string | null>;
}

const PROFILE_FILTERS = [
  { name: 'Style profiles', extensions: [PROFILE_FILE_EXTENSION.slice(1)] },
  { name: 'All files', extensions: ['*'] },
];

export const PROFILE_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Import a style profile',
  properties: ['openFile'],
  filters: PROFILE_FILTERS,
};

/** The file name a profile called `name` is offered under. */
export function profileFileName(name: string): string {
  const safe = removeForbiddenCharacters(name)
    .replace(/[. ]+$/, '')
    .trim();
  const base = safe === '' ? 'profile' : safe;
  // `CON.ordprofile` and the like name a device on Windows.
  return `${isReservedDeviceName(base) ? `${base}_` : base}${PROFILE_FILE_EXTENSION}`;
}

/** `file` with the profile extension when it was given without one. */
function withExtension(file: string): string {
  return file.toLowerCase().endsWith(PROFILE_FILE_EXTENSION)
    ? file
    : `${file}${PROFILE_FILE_EXTENSION}`;
}

export function createProfileHandlers(
  context: ProfileHandlerContext,
): Pick<IpcHandlers, keyof ProfileChannels> {
  const { profiles } = context;
  return {
    'profiles.list': () => profiles.list(),
    'profiles.get': ({ id }) => profiles.get(id),
    'profiles.save': ({ id, profile }) => profiles.save(id, profile),
    'profiles.rename': ({ id, name }) => profiles.rename(id, name),
    'profiles.duplicate': ({ id }) => profiles.duplicate(id),
    'profiles.delete': async ({ id }) => {
      await profiles.delete(id, context.trashItem);
      return null;
    },
    'profiles.exportFile': async ({ id, parts, author }) => {
      const { profile } = await profiles.get(id);
      const chosen = await context.showSaveDialog({
        title: 'Export a style profile',
        defaultPath: profileFileName(profile.manifest.name),
        filters: PROFILE_FILTERS,
      });
      if (chosen === null) return null;
      const file = withExtension(chosen);
      await profiles.exportFile(id, parts, author, file);
      return path.basename(file);
    },
    'profiles.pickFile': async () => {
      const [file] = await context.showOpenDialog(PROFILE_OPEN_DIALOG);
      return file ?? null;
    },
    'profiles.previewImport': ({ path: file }) => profiles.previewImport(file),
    'profiles.import': ({ path: file, parts, name }) => profiles.import(file, parts, name),
  };
}
