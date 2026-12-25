/**
 * The `styleFolders.*` channels: the link service answers them; the main process adds the
 * dialogs that choose a folder (to open, or to make a new one) and the file a version is saved
 * as. The page never sees a path: the folder a link watches is the one the person chose here, and
 * the file made for the install dialog is named by a token, like any file offered for install.
 */
import path from 'node:path';
import {
  BUILTIN_LAYOUT_PRESETS,
  LAYOUT_PRESET_FILE_EXTENSION,
  STYLE_PACK_FILE_EXTENSION,
  builtinAsLayoutPreset,
} from '@ord/core';
import type { LayoutPreset, LookSource, StyleFolderChannels } from '@ord/core';
import { OrdError, prepareLookFolder, prepareStyleFolder, writeStyleFolder } from '@ord/server';
import type {
  DraftStore,
  LayoutPresetService,
  LookStarterSource,
  StarterFolder,
  StarterSource,
  StyleLinkService,
  StylePackService,
} from '@ord/server';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { createLayoutPresetOffers } from './layout-preset-handlers.ts';
import { offeredFileName, withExtension } from '../files/save-files.ts';
import type { SaveDialogOptions } from '../files/save-files.ts';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OfferedPaths } from '../validate/offered-paths.ts';
import type { OpenDialogOptions } from './handlers.ts';

export interface StyleFolderHandlerContext {
  styleFolders: StyleLinkService;
  drafts: DraftStore;
  stylePacks: StylePackService;
  /** The person's own layout presets: a look folder can start from one, and a look can be kept in them. */
  layoutPresets: LayoutPresetService;
  /**
   * Core's `newFolder`, which makes the text that explains a new folder: loaded when a folder is
   * made, so that the application does not carry those texts.
   */
  folderStarter(): Promise<(from: string) => StarterFolder>;
  /** Core's `newFolderFromPreset`, loaded when a look folder is made, as {@link folderStarter} is. */
  lookStarter(): Promise<LookStarterSource['newLook']>;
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

/** The layout preset a look folder is started from. */
async function lookPresetOf(
  context: StyleFolderHandlerContext,
  from: LookSource,
): Promise<LayoutPreset> {
  switch (from.kind) {
    case 'builtin': {
      const named = from.id.startsWith('builtin:') ? from.id : `builtin:${from.id}`;
      const builtin = BUILTIN_LAYOUT_PRESETS.find((candidate) => candidate.id === named);
      if (builtin === undefined) {
        throw new OrdError('BAD_REQUEST', `"${from.id}" is not a built-in layout preset.`);
      }
      return builtinAsLayoutPreset(builtin);
    }
    case 'saved':
      return (await context.layoutPresets.get(from.id)).layoutPreset;
    case 'preset':
      return from.preset;
  }
}

/** What a look folder started from `from` holds; nothing is written. */
async function prepareLook(context: StyleFolderHandlerContext, from: LookSource) {
  const { stylePacks, drafts } = context;
  const preset = await lookPresetOf(context, from);
  return prepareLookFolder(preset, {
    newLook: await context.lookStarter(),
    async find(id) {
      const sha256 = await stylePacks.installedHash(id);
      if (sha256 !== null) {
        const pack = await stylePacks.get(sha256);
        return { ...pack, directory: stylePacks.directory(sha256) };
      }
      const draft = await drafts.find(id);
      return draft === null ? null : { ...draft.pack, directory: draft.directory };
    },
  });
}

export function createStyleFolderHandlers(
  context: StyleFolderHandlerContext,
  stylePackOffers: OfferedPaths,
  layoutPresetOffers: OfferedPaths = createLayoutPresetOffers(),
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
      if (outcome.status === 'cancelled') return outcome;
      if (outcome.status !== 'linked') {
        throw new OrdError('BAD_REQUEST', 'The folder made could not be watched.');
      }
      return outcome;
    },
    'styleFolders.open': async ({ type }) => {
      const [folder] = await context.showOpenDialog(STYLE_FOLDER_OPEN_DIALOG, 'style-folder');
      return folder === undefined ? { status: 'cancelled' } : styleFolders.open(folder, type);
    },
    'styleFolders.previewLook': async ({ from }) => ({
      unheld: (await prepareLook(context, from)).unheld,
    }),
    'styleFolders.createLook': async ({ from }) => {
      const prepared = await prepareLook(context, from);
      const chosen = await context.showSaveDialog(
        {
          title: 'New look folder',
          defaultPath: 'my-look',
          filters: [],
          // A folder that is there is taken when it is empty: nothing to ask before replacing.
          properties: [],
        },
        'style-folder',
      );
      if (chosen === null) return { status: 'cancelled' };
      const written = await writeStyleFolder(chosen, prepared);
      if (written.problems.length > 0) {
        context.warn('A new look folder did not pass its own check.', written.problems);
        throw new OrdError('INTERNAL', 'The folder made does not pass its own check.');
      }
      const outcome = await styleFolders.open(chosen, 'look');
      if (outcome.status === 'cancelled') return outcome;
      if (outcome.status !== 'linked') {
        throw new OrdError('BAD_REQUEST', 'The folder made could not be watched.');
      }
      return { status: 'linked', state: outcome.state, unheld: prepared.unheld };
    },
    'styleFolders.applied': ({ link, number, given, sha256 }) =>
      styleFolders.applied(link, number, given, sha256),
    'styleFolders.saveLayout': ({ link, preset, replace }) =>
      styleFolders.saveLayout(link, preset, replace),
    'styleFolders.saveToMine': async ({ link }) =>
      context.layoutPresets.save(null, await styleFolders.lookPreset(link, 'drafts')),
    'styleFolders.follow': async ({ project, carry }) => styleFolders.follow(project, carry),
    'styleFolders.show': async ({ link, number }) => styleFolders.show(link, number),
    'styleFolders.useVersion': ({ link, number, replace }) =>
      styleFolders.useVersion(link, number, replace),
    'styleFolders.stop': async ({ link }) => {
      await styleFolders.stop(link);
      return null;
    },
    'styleFolders.saveAs': async ({ link }) => {
      const { name, kind } = styleFolders.stateOf(link);
      const look = kind === 'look';
      const extension = look ? LAYOUT_PRESET_FILE_EXTENSION : STYLE_PACK_FILE_EXTENSION;
      const chosen = await context.showSaveDialog(
        {
          title: look ? 'Save the look as a file' : 'Save the style as a file',
          defaultPath: offeredFileName(name, extension, look ? 'layoutPreset' : 'style'),
          filters: [
            {
              name: look ? 'Layout presets' : 'Style packs',
              extensions: [extension.slice(1)],
            },
          ],
          properties: ['showOverwriteConfirmation'],
        },
        'style-folder',
      );
      if (chosen === null) return null;
      const file = await withExtension(chosen, extension);
      await styleFolders.saveVersion(link, file);
      return path.basename(file);
    },
    'styleFolders.offer': async ({ link }) => {
      const file = await styleFolders.offer(link);
      return (
        styleFolders.stateOf(link).kind === 'look' ? layoutPresetOffers : stylePackOffers
      ).offer(file);
    },
    'styleFolders.drafts': ({ except, want }) =>
      want === undefined ? styleFolders.drafts(except) : styleFolders.drafts(except, want),
  };
}
