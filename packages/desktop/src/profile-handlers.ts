/**
 * The `profiles.*` channels: the profile service answers them; the main process adds the open and
 * save dialogs. The page never sees a path: a file to import is named by a random token the main
 * process gave for it, for a file the user picked in the open dialog or dropped on the page (whose
 * path the preload gave the page, as for any dropped file; only absolute paths on this computer
 * are taken). A profile is exported under its own name, made safe for a file name.
 */
import path from 'node:path';
import { PROFILE_FILE_EXTENSION } from '@ord/core';
import type { ProfileChannels } from '@ord/core';
import type { ProfileService, TrashItem } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import { createOfferedPaths } from './offered-paths.ts';
import { offeredFileName, withExtension } from './save-files.ts';
import type { SaveDialogOptions } from './save-files.ts';

export interface ProfileHandlerContext {
  profiles: ProfileService;
  trashItem: TrashItem;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string[]>;
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions): Promise<string | null>;
}

const PROFILE_FILTER = { name: 'Style profiles', extensions: [PROFILE_FILE_EXTENSION.slice(1)] };
const PROFILE_FILTERS = [PROFILE_FILTER, { name: 'All files', extensions: ['*'] }];

export const PROFILE_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Import a style profile',
  properties: ['openFile'],
  filters: PROFILE_FILTERS,
};

/** The file name a profile called `name` is offered under. */
export function profileFileName(name: string): string {
  return offeredFileName(name, PROFILE_FILE_EXTENSION, 'profile');
}

/** Most files offered for import whose tokens are kept; older tokens are forgotten. */
const MAX_OFFERED_FILES = 32;

export function createProfileHandlers(
  context: ProfileHandlerContext,
): Pick<IpcHandlers, keyof ProfileChannels> {
  const { profiles } = context;
  const offered = createOfferedPaths(
    MAX_OFFERED_FILES,
    'That style profile file is no longer at hand; choose it again.',
  );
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
        // Only the profile filter, so that the dialog itself adds the extension (where the
        // system's dialog does) and asks before replacing a file of that name.
        filters: [PROFILE_FILTER],
        properties: ['showOverwriteConfirmation'],
      });
      if (chosen === null) return null;
      const file = await withExtension(chosen, PROFILE_FILE_EXTENSION);
      await profiles.exportFile(id, parts, author, file);
      return path.basename(file);
    },
    'profiles.pickFile': async () => {
      const [file] = await context.showOpenDialog(PROFILE_OPEN_DIALOG);
      return file === undefined ? null : offered.offer(file);
    },
    'profiles.dropFile': async ({ path: file }) => offered.offer(file),
    'profiles.previewImport': async ({ token }) => profiles.previewImport(offered.path(token)),
    'profiles.import': async ({ token, sha256, parts, name }) =>
      profiles.import(offered.path(token), sha256, parts, name),
  };
}
