/**
 * The `styleFolders.*` channels: the link service answers them; the main process adds the
 * dialogs that choose a folder (to open, or to make a new one) and the file a version is saved
 * as. The page never sees a path: the folder a link watches is the one the person chose here, and
 * the file made for the install dialog is named by a token, like any file offered for install.
 */
import path from 'node:path';
import { STYLE_PACK_FILE_EXTENSION } from '@ord/core';
import type { StyleFolderChannels } from '@ord/core';
import { OrdError, prepareStyleFolder, writeStyleFolder } from '@ord/server';
import type {
  DraftStore,
  StarterFolder,
  StarterSource,
  StyleLinkService,
  StylePackService,
} from '@ord/server';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { offeredFileName, withExtension } from '../files/save-files.ts';
import type { SaveDialogOptions } from '../files/save-files.ts';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OfferedPaths } from '../validate/offered-paths.ts';
import type { OpenDialogOptions } from './handlers.ts';

export interface StyleFolderHandlerContext {
  styleFolders: StyleLinkService;
  drafts: DraftStore;
  stylePacks: StylePackService;
  /**
   * Core's `newFolder`, which makes the text that explains a new folder: loaded when a folder is
   * made, so that the application does not carry those texts.
   */
  folderStarter(): Promise<(from: string) => StarterFolder>;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions, purpose: DialogPurpose): Promise<string | null>;
  /** Warns of something that fails no request. */
  warn(message: string, error: unknown): void;
}

export const STYLE_FOLDER_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Open a style folder',
  properties: ['openDirectory'],
  filters: [],
};

/** Where a style a new folder can start from is kept: the installed packs, then the drafts. */
async function findStarter(
  context: StyleFolderHandlerContext,
  id: string,
): ReturnType<StarterSource['find']> {
  const { stylePacks, drafts } = context;
  const sha256 = await stylePacks.installedHash(id);
  if (sha256 !== null) {
    const pack = await stylePacks.get(sha256);
    return { manifest: pack.manifest, directory: stylePacks.directory(sha256) };
  }
  const draft = await drafts.find(id);
  return draft === null ? null : { manifest: draft.pack.manifest, directory: draft.directory };
}

export function createStyleFolderHandlers(
  context: StyleFolderHandlerContext,
  stylePackOffers: OfferedPaths,
): Pick<IpcHandlers, keyof StyleFolderChannels> {
  const { styleFolders } = context;
  return {
    'styleFolders.create': async ({ from }) => {
      const newFolder = await context.folderStarter();
      const prepared = await prepareStyleFolder(from, {
        newFolder,
        find: (id) => findStarter(context, id),
      });
      const chosen = await context.showSaveDialog(
        {
          title: 'New style folder',
          defaultPath: `my-${prepared.type}`,
          filters: [],
          // A folder that is there is taken when it is empty: nothing to ask before replacing.
          properties: [],
        },
        'style-folder',
      );
      if (chosen === null) return { status: 'cancelled' };
      const written = await writeStyleFolder(chosen, prepared);
      if (written.problems.length > 0) {
        context.warn('A new style folder did not pass its own check.', written.problems);
        throw new OrdError('INTERNAL', 'The folder made does not pass its own check.');
      }
      const outcome = await styleFolders.open(chosen, prepared.type);
      if (outcome.status !== 'linked') {
        throw new OrdError('BAD_REQUEST', 'The folder made could not be watched.');
      }
      return outcome;
    },
    'styleFolders.open': async ({ type }) => {
      const [folder] = await context.showOpenDialog(STYLE_FOLDER_OPEN_DIALOG, 'style-folder');
      return folder === undefined ? { status: 'cancelled' } : styleFolders.open(folder, type);
    },
    'styleFolders.follow': async ({ project, carry }) => styleFolders.follow(project, carry),
    'styleFolders.show': async ({ link, number }) => styleFolders.show(link, number),
    'styleFolders.useVersion': ({ link, number, replace }) =>
      styleFolders.useVersion(link, number, replace),
    'styleFolders.stop': async ({ link }) => {
      await styleFolders.stop(link);
      return null;
    },
    'styleFolders.saveAs': async ({ link }) => {
      const { name } = styleFolders.stateOf(link);
      const chosen = await context.showSaveDialog(
        {
          title: 'Save the style as a file',
          defaultPath: offeredFileName(name, STYLE_PACK_FILE_EXTENSION, 'style'),
          filters: [{ name: 'Style packs', extensions: [STYLE_PACK_FILE_EXTENSION.slice(1)] }],
          properties: ['showOverwriteConfirmation'],
        },
        'style-folder',
      );
      if (chosen === null) return null;
      const file = await withExtension(chosen, STYLE_PACK_FILE_EXTENSION);
      await styleFolders.saveVersion(link, file);
      return path.basename(file);
    },
    'styleFolders.offer': async ({ link }) => stylePackOffers.offer(await styleFolders.offer(link)),
    'styleFolders.drafts': ({ except }) => styleFolders.drafts(except),
  };
}
