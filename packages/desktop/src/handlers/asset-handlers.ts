/**
 * The `assets.*` channels and `dialog.pickAsset`: the library's asset folder answers them; the
 * main process adds the open dialog. The page never sends or receives a path: the file chosen
 * is read, checked and added here, and the page gets the file's hash, kind and name.
 */
import type { AssetChannels, AssetType, AssetUsage } from '@ord/core';
import type { AssetLibrary, TrashItem } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';

export interface AssetHandlerContext {
  assets: AssetLibrary;
  /** Who uses the files of the asset folder (the projects, layout presets and queued jobs). */
  assetUsage(sha256: readonly string[] | null, places: boolean): Promise<AssetUsage[]>;
  /** Moves a file to the system's trash. */
  trashItem: TrashItem;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
}

/** The extensions the open dialog lists for each kind of file. */
const EXTENSIONS: Readonly<Record<AssetType, readonly string[]>> = {
  png: ['png'],
  jpeg: ['jpg', 'jpeg'],
  webp: ['webp'],
  gif: ['gif'],
  mp4: ['mp4', 'm4v'],
  webm: ['webm'],
  mov: ['mov', 'qt'],
  mkv: ['mkv', 'mka'],
  m4a: ['m4a'],
  mp3: ['mp3'],
  ogg: ['ogg', 'oga', 'opus'],
  wav: ['wav'],
  flac: ['flac'],
};

/**
 * The open dialog for a file of `types`: only those kinds are listed (the file's first bytes
 * decide its kind anyway).
 */
export function assetDialogOptions(types: readonly AssetType[]): OpenDialogOptions {
  const count = (kinds: readonly AssetType[]): number =>
    types.filter((type) => kinds.includes(type)).length;
  const videos = count(['mp4', 'webm', 'mov', 'mkv']);
  const sounds = count(['mp3', 'ogg', 'wav', 'flac', 'm4a']);
  const [title, name] =
    videos + sounds === 0
      ? ['Choose a picture', 'Pictures']
      : videos === types.length
        ? ['Choose a video', 'Videos']
        : sounds === types.length
          ? ['Choose a sound file', 'Sound files']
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
      const [file] = await context.showOpenDialog(assetDialogOptions(types), 'add-asset');
      return file === undefined ? null : assets.addFile(file, types);
    },
    'assets.addPicture': ({ png, name }) =>
      assets.addPng(png instanceof Uint8Array ? png : new Uint8Array(png), name),
    'assets.removeUnused': async ({ keep, only }) => ({
      removed: await assets.removeUnused(keep, only),
    }),
    'assets.unused': ({ keep }) => assets.unusedFiles(keep),
    'assets.usage': ({ sha256, places }) => context.assetUsage(sha256, places),
    'assets.trash': async ({ sha256 }) => {
      await assets.trash(sha256, context.trashItem);
      return null;
    },
  };
}
