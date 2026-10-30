/**
 * The `assets.*` channels and `dialog.pickAsset`: the library's asset folder answers them; the
 * main process adds the open dialog. The page never sends or receives a path: the file chosen
 * is read, checked and added here, and the page gets the file's hash, kind and name.
 */
import type { AssetChannels, AssetType } from '@ord/core';
import type { AssetLibrary } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';

export interface AssetHandlerContext {
  assets: AssetLibrary;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string[]>;
}

/** The extensions the open dialog lists for each kind of file. */
const EXTENSIONS: Readonly<Record<AssetType, readonly string[]>> = {
  png: ['png'],
  jpeg: ['jpg', 'jpeg'],
  webp: ['webp'],
  gif: ['gif'],
  mp4: ['mp4', 'm4v'],
  webm: ['webm'],
};

/**
 * The open dialog for a file of `types`: only those kinds are listed (the file's first bytes
 * decide its kind anyway).
 */
export function assetDialogOptions(types: readonly AssetType[]): OpenDialogOptions {
  const videos = types.filter((type) => type === 'mp4' || type === 'webm').length;
  const [title, name] =
    videos === 0
      ? ['Choose a picture', 'Pictures']
      : videos === types.length
        ? ['Choose a video', 'Videos']
        : ['Choose a file', 'Supported files'];
  return {
    title,
    properties: ['openFile'],
    filters: [{ name, extensions: types.flatMap((type) => EXTENSIONS[type]) }],
  };
}

export function createAssetHandlers(
  context: AssetHandlerContext,
): Pick<IpcHandlers, keyof AssetChannels> {
  const { assets } = context;
  return {
    'assets.list': () => assets.list(),
    'dialog.pickAsset': async ({ types }) => {
      const [file] = await context.showOpenDialog(assetDialogOptions(types));
      return file === undefined ? null : assets.addFile(file, types);
    },
    'assets.removeUnused': async ({ keep }) => ({ removed: await assets.removeUnused(keep) }),
    'assets.unusedSize': ({ keep }) => assets.unusedSize(keep),
  };
}
