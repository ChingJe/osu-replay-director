/**
 * The `stylePacks.*` channels: the style pack service answers them; the main process adds the
 * open dialog. The page never sees a path: a file to install is named by a random token the main
 * process gave for it, for a file the user picked in the open dialog.
 */
import { STYLE_PACK_FILE_EXTENSION } from '@ord/core';
import type { StylePackChannels } from '@ord/core';
import type { StylePackService } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { createOfferedPaths } from '../validate/offered-paths.ts';
import type { OfferedPaths } from '../validate/offered-paths.ts';

export interface StylePackHandlerContext {
  stylePacks: StylePackService;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
}

const STYLE_PACK_FILTER = { name: 'Style packs', extensions: [STYLE_PACK_FILE_EXTENSION.slice(1)] };

export const STYLE_PACK_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Import a style pack',
  properties: ['openFile'],
  filters: [STYLE_PACK_FILTER, { name: 'All files', extensions: ['*'] }],
};

/** Most files offered for install whose tokens are kept; older tokens are forgotten. */
const MAX_OFFERED_FILES = 16;

/**
 * The files offered for install, by token: the ones the person picked, and the ones made from a
 * watched folder's version (`styleFolders.offer`), so that both go through the same install.
 */
export function createStylePackOffers(): OfferedPaths {
  return createOfferedPaths(
    MAX_OFFERED_FILES,
    'That style pack file is no longer at hand; choose it again.',
  );
}

export function createStylePackHandlers(
  context: StylePackHandlerContext,
  offered: OfferedPaths = createStylePackOffers(),
): Pick<IpcHandlers, keyof StylePackChannels> {
  const { stylePacks } = context;
  return {
    'stylePacks.list': () => stylePacks.list(),
    'stylePacks.pickFile': async () => {
      const [file] = await context.showOpenDialog(STYLE_PACK_OPEN_DIALOG, 'import-style-pack');
      return file === undefined ? null : offered.offer(file);
    },
    'stylePacks.previewInstall': ({ token }) => stylePacks.preview(offered.path(token)),
    'stylePacks.install': ({ token, sha256, replace }) =>
      stylePacks.install(offered.path(token), sha256, replace),
    'stylePacks.remove': async ({ id }) => {
      await stylePacks.remove(id);
      return null;
    },
  };
}
