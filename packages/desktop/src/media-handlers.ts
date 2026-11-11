/**
 * The `media.*` channels: the files the user brings into the library (chosen in the open dialog
 * and named by tokens from then on; the page never sends a path), the state of the files the
 * library points to, and the peaks the page keeps of a sound.
 */
import type { MediaChannels } from '@ord/core';
import type { ImportJobs, MediaService, PeaksStore } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import { createOfferedPaths } from './offered-paths.ts';

export interface MediaHandlerContext {
  peaks: PeaksStore;
  imports: ImportJobs;
  mediaFiles: MediaService;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string[]>;
}

/** Most files whose tokens are kept (a few drops of several files); older tokens are forgotten. */
const MAX_OFFERED_MEDIA = 512;

/** The extensions of the files "Add file…" lists: what the application reads or converts. */
export const MEDIA_EXTENSIONS: readonly string[] = [
  ...['mp4', 'm4v', 'mov', 'qt', 'mkv', 'webm', 'avi', 'ts', 'm2ts', 'mts', 'flv', 'wmv', 'mxf'],
  ...['mpg', 'mpeg', 'vob', 'mka', 'm4a', 'mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'aac'],
  ...['ac3', 'wma', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'heif', 'avif'],
];

/** The open dialog of "Add file…": every kind of file the panel takes, several at once when asked. */
export function mediaDialogOptions(multiple: boolean): OpenDialogOptions {
  return {
    title: multiple ? 'Add files' : 'Add a file',
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [
      { name: 'Videos, sounds and pictures', extensions: [...MEDIA_EXTENSIONS] },
      { name: 'All files', extensions: ['*'] },
    ],
  };
}

export function createMediaHandlers(
  context: MediaHandlerContext,
): Pick<IpcHandlers, keyof MediaChannels> {
  const offered = createOfferedPaths(
    MAX_OFFERED_MEDIA,
    'That file is no longer at hand; choose it again.',
  );
  return {
    'dialog.pickMedia': async ({ multiple, prefs }) => {
      const files = await context.showOpenDialog(mediaDialogOptions(multiple));
      const found = [];
      for (const file of files)
        found.push(await context.mediaFiles.inspect(file, offered.offer(file), prefs));
      return found;
    },
    'media.inspect': async ({ tokens, prefs }) => {
      const found = [];
      for (const token of tokens)
        found.push(await context.mediaFiles.inspect(offered.path(token), token, prefs));
      return found;
    },
    'media.import': async ({ items }) => {
      // Every token is known before any job starts: a request is not half done.
      const files = items.map((item) => offered.path(item.token));
      return {
        jobs: items.map((item, index) => ({
          token: item.token,
          jobId: context.imports.start({
            file: files[index]!,
            store: item.store,
            quality: item.quality,
            size: item.size,
            sounds: item.sounds,
          }),
        })),
      };
    },
    'media.cancelImport': async ({ jobId }) => {
      context.imports.cancel(jobId);
      return null;
    },
    'media.status': ({ keys }) => context.mediaFiles.status(keys),
    'media.savePeaks': async ({ key, stream, window, peaks }) => {
      await context.peaks.save(key, stream, window, peaks);
      return null;
    },
  };
}
