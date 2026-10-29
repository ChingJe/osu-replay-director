/**
 * The `profiles.*` channels: the profile service answers them; the main process adds the open and
 * save dialogs. The page never sees a path: a file to import is named by a random token the main
 * process gave for it, for a file the user picked in the open dialog or dropped on the page (whose
 * path the preload gave the page, as for any dropped file; only absolute paths on this computer
 * are taken). A profile is exported under its own name, made safe for a file name.
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { PROFILE_FILE_EXTENSION, isReservedDeviceName, removeForbiddenCharacters } from '@ord/core';
import type { ProfileChannels } from '@ord/core';
import { OrdError } from '@ord/server';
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

/** Most files offered for import whose tokens are kept; older tokens are forgotten. */
const MAX_OFFERED_FILES = 32;

/** The files offered for import, each by a random token the page names it with. */
function offeredFiles() {
  const files = new Map<string, string>();
  return {
    /** A new token for `file`. */
    offer(file: string): string {
      const token = randomBytes(16).toString('hex');
      files.set(token, file);
      if (files.size > MAX_OFFERED_FILES) files.delete(files.keys().next().value!);
      return token;
    },
    /** The file `token` names; NOT_FOUND when it names none. */
    file(token: string): string {
      const file = files.get(token);
      if (file === undefined) {
        throw new OrdError(
          'NOT_FOUND',
          'That style profile file is no longer at hand; choose it again.',
        );
      }
      return file;
    },
  };
}

export function createProfileHandlers(
  context: ProfileHandlerContext,
): Pick<IpcHandlers, keyof ProfileChannels> {
  const { profiles } = context;
  const offered = offeredFiles();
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
      return file === undefined ? null : offered.offer(file);
    },
    'profiles.dropFile': async ({ path: file }) => offered.offer(file),
    'profiles.previewImport': async ({ token }) => profiles.previewImport(offered.file(token)),
    'profiles.import': async ({ token, sha256, parts, name }) =>
      profiles.import(offered.file(token), sha256, parts, name),
  };
}
