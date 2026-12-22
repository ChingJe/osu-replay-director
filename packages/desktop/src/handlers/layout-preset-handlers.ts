/**
 * The `layoutPresets.*` channels: the layout preset service answers them; the main process adds the open and
 * save dialogs. The page never sees a path: a file to import is named by a random token the main
 * process gave for it, for a file the user picked in the open dialog or dropped on the page (whose
 * path the preload gave the page, as for any dropped file; only absolute paths on this computer
 * are taken). A layout preset is exported under its own name, made safe for a file name.
 */
import path from 'node:path';
import { LAYOUT_PRESET_FILE_EXTENSION } from '@ord/core';
import type { LayoutPresetChannels } from '@ord/core';
import type { LayoutPresetService, TrashItem } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { createOfferedPaths } from '../validate/offered-paths.ts';
import type { OfferedPaths } from '../validate/offered-paths.ts';
import { offeredFileName, withExtension } from '../files/save-files.ts';
import type { SaveDialogOptions } from '../files/save-files.ts';

export interface LayoutPresetHandlerContext {
  layoutPresets: LayoutPresetService;
  trashItem: TrashItem;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions, purpose: DialogPurpose): Promise<string | null>;
}

const LAYOUT_PRESET_FILTER = {
  name: 'Layout presets',
  extensions: [LAYOUT_PRESET_FILE_EXTENSION.slice(1)],
};
const LAYOUT_PRESET_FILTERS = [LAYOUT_PRESET_FILTER, { name: 'All files', extensions: ['*'] }];

export const LAYOUT_PRESET_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Import a layout preset',
  properties: ['openFile'],
  filters: LAYOUT_PRESET_FILTERS,
};

/** The file name a layout preset called `name` is offered under. */
export function layoutPresetFileName(name: string): string {
  return offeredFileName(name, LAYOUT_PRESET_FILE_EXTENSION, 'layoutPreset');
}

/** Most files offered for import whose tokens are kept; older tokens are forgotten. */
const MAX_OFFERED_FILES = 32;

/** The files offered for import: those picked or dropped, and those a watched look folder made. */
export function createLayoutPresetOffers(): OfferedPaths {
  return createOfferedPaths(
    MAX_OFFERED_FILES,
    'That layout preset file is no longer at hand; choose it again.',
  );
}

export function createLayoutPresetHandlers(
  context: LayoutPresetHandlerContext,
  offered: OfferedPaths = createLayoutPresetOffers(),
): Pick<IpcHandlers, keyof LayoutPresetChannels> {
  const { layoutPresets } = context;
  return {
    'layoutPresets.list': () => layoutPresets.list(),
    'layoutPresets.listNewer': () => layoutPresets.listNewer(),
    'layoutPresets.get': ({ id }) => layoutPresets.get(id),
    'layoutPresets.save': ({ id, layoutPreset }) => layoutPresets.save(id, layoutPreset),
    'layoutPresets.pendingUpgrades': () => layoutPresets.pendingUpgrades(),
    'layoutPresets.writeUpgraded': ({ id, layoutPreset }) =>
      layoutPresets.writeUpgraded(id, layoutPreset),
    'layoutPresets.rename': ({ id, name }) => layoutPresets.rename(id, name),
    'layoutPresets.duplicate': ({ id }) => layoutPresets.duplicate(id),
    'layoutPresets.delete': async ({ id }) => {
      await layoutPresets.delete(id, context.trashItem);
      return null;
    },
    'layoutPresets.exportFile': async ({ id, parts, author }) => {
      const { layoutPreset } = await layoutPresets.get(id);
      const chosen = await context.showSaveDialog(
        {
          title: 'Export a layout preset',
          defaultPath: layoutPresetFileName(layoutPreset.manifest.name),
          // Only the layout preset filter, so that the dialog itself adds the extension (where the
          // system's dialog does) and asks before replacing a file of that name.
          filters: [LAYOUT_PRESET_FILTER],
          properties: ['showOverwriteConfirmation'],
        },
        'export-layout-preset',
      );
      if (chosen === null) return null;
      const file = await withExtension(chosen, LAYOUT_PRESET_FILE_EXTENSION);
      await layoutPresets.exportFile(id, parts, author, file);
      return path.basename(file);
    },
    'layoutPresets.pickFile': async () => {
      const [file] = await context.showOpenDialog(
        LAYOUT_PRESET_OPEN_DIALOG,
        'import-layout-preset',
      );
      return file === undefined ? null : offered.offer(file);
    },
    'layoutPresets.dropFile': async ({ path: file }) => offered.offer(file),
    'layoutPresets.previewImport': async ({ token }) =>
      layoutPresets.previewImport(offered.path(token)),
    'layoutPresets.import': async ({ token, sha256, parts, name, stylePacks }) =>
      layoutPresets.import(offered.path(token), sha256, parts, name, stylePacks),
  };
}
