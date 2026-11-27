/**
 * The `media.*` channels: the files the user brings into the library (chosen in the open dialog
 * and named by tokens from then on; the page never sends a path), the state of the files the
 * library points to, and the peaks the page keeps of a sound.
 */
import { MEDIA_LIMITS } from '@ord/core';
import { randomBytes } from 'node:crypto';
import type { MediaChannels, RelinkCandidate } from '@ord/core';
import { OrdError, refusedInspection } from '@ord/server';
import type { ImportJobs, MediaService, PeaksStore, TrashItem } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { NETWORK_SHARE_MESSAGE, isLocalPath } from '../validate/offered-paths.ts';
import type { OfferedPaths } from '../validate/offered-paths.ts';

export interface MediaHandlerContext {
  peaks: PeaksStore;
  imports: ImportJobs;
  mediaFiles: MediaService;
  /** Shows a file in the system's file manager. */
  showInFolder(file: string): void;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
  /** Moves a file or folder to the system's trash. */
  trashItem: TrashItem;
}

/** Most files offered to relink linked files to (a folder of recordings that moved); older tokens are forgotten. */
const MAX_OFFERED_RELINKS = 1024;

/** How many dropped files are inspected at the same time (each may be looked at by ffmpeg, which can take seconds). */
const DROP_INSPECT_CONCURRENCY = 4;

/** The extensions of the files "Add file…" lists: what the application reads or converts. */
export const MEDIA_EXTENSIONS: readonly string[] = [
  ...['mp4', 'm4v', 'mov', 'qt', 'mkv', 'webm', 'avi', 'ts', 'm2ts', 'mts', 'flv', 'wmv', 'mxf'],
  ...['mpg', 'mpeg', 'vob', 'mka', 'm4a', 'mp3', 'ogg', 'oga', 'opus', 'wav', 'flac'],
  ...['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic', 'heif', 'avif'],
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

/**
 * The `media.*` handlers. `offered` is the store of the files the user chose or dropped, shared
 * with `library.import` so that the token of a replay or beatmap in a drop of files is the one
 * the library takes.
 */
export function createMediaHandlers(
  context: MediaHandlerContext,
  offered: OfferedPaths,
): Pick<IpcHandlers, keyof MediaChannels> {
  // The files a relink may point at: a candidate the main process found, or one the user chose.
  const relinks = new Map<string, { key: string; file: string }>();
  const offerRelink = (key: string, file: string, candidate: RelinkCandidate): RelinkCandidate => {
    const token = randomBytes(16).toString('hex');
    relinks.set(token, { key, file });
    if (relinks.size > MAX_OFFERED_RELINKS) relinks.delete(relinks.keys().next().value!);
    return { ...candidate, token };
  };
  return {
    'dialog.pickMedia': async ({ multiple, prefs }) => {
      const files = await context.showOpenDialog(mediaDialogOptions(multiple), 'add-media');
      const found = [];
      for (const file of files)
        found.push(await context.mediaFiles.inspect(file, offered.offer(file), prefs));
      return found;
    },
    'media.dropFiles': async ({ paths, prefs }) => {
      // Several files are looked at at once (each may wait for ffmpeg), the answers in the order dropped.
      const found = new Array<Awaited<ReturnType<MediaService['inspect']>>>(paths.length);
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < paths.length) {
          const index = next++;
          const file = paths[index]!;
          if (!isLocalPath(file)) {
            found[index] = refusedInspection(file, prefs, NETWORK_SHARE_MESSAGE);
            continue;
          }
          const token = offered.offer(file);
          try {
            found[index] = await context.mediaFiles.inspect(file, token, prefs);
          } catch (error) {
            // A folder or a file that cannot be read is told on its own; the others are still inspected.
            if (!(error instanceof OrdError)) throw error;
            found[index] = refusedInspection(file, prefs, error.message);
          }
        }
      };
      await Promise.all(Array.from({ length: DROP_INSPECT_CONCURRENCY }, worker));
      return found;
    },
    'media.inspect': async ({ tokens, prefs }) => {
      const found = [];
      for (const token of tokens)
        found.push(await context.mediaFiles.inspect(offered.path(token), token, prefs));
      return found;
    },
    'media.inspectSetFile': async ({ url, prefs }) => {
      const file = await context.mediaFiles.setFile(url);
      return context.mediaFiles.inspect(file, offered.offer(file), prefs);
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
            ...(item.beatmapVideo === undefined ? {} : { beatmapVideo: item.beatmapVideo }),
          }),
        })),
      };
    },
    'media.cancelImport': async ({ jobId }) => {
      context.imports.cancel(jobId);
      return null;
    },
    'media.status': ({ keys }) => context.mediaFiles.status(keys),
    'media.importCount': async () => ({ count: context.imports.running }),
    'media.relinkCandidates': async ({ key }) =>
      (await context.mediaFiles.relinkCandidates(key)).map(({ file, candidate }) =>
        offerRelink(key, file, candidate),
      ),
    'dialog.pickRelink': async ({ key }) => {
      const [file] = await context.showOpenDialog(mediaDialogOptions(false), 'relink-media');
      if (file === undefined) return null;
      return offerRelink(key, file, await context.mediaFiles.compareChosen(key, file));
    },
    'media.relink': async ({ key, token }) => {
      const offered = relinks.get(token);
      if (offered === undefined || offered.key !== key) {
        throw new OrdError('NOT_FOUND', 'That file is no longer at hand; choose it again.');
      }
      const status = await context.mediaFiles.relink(key, offered.file);
      // A token serves one relink; after a failure it stays, so that the user can try again.
      relinks.delete(token);
      return status;
    },
    'media.acceptChange': ({ key }) => context.mediaFiles.acceptChange(key),
    'media.removeLink': async ({ key }) => {
      await context.mediaFiles.removeLink(key, context.trashItem);
      return null;
    },
    'media.copyLinked': async ({ key }) => {
      const file = await context.mediaFiles.copyableOriginal(key);
      return {
        jobId: context.imports.start({
          file,
          store: 'copy',
          copyOf: key,
          quality: 'balanced',
          size: 'full',
          // Every track the file has (the job keeps those it holds).
          sounds: {
            tracks: Array.from({ length: MEDIA_LIMITS.soundTracks }, (_, index) => index),
            mix: false,
          },
        }),
      };
    },
    'media.showFile': async ({ key }) => {
      context.showInFolder(await context.mediaFiles.locate(key));
      return null;
    },
    'media.savePeaks': async ({ key, stream, window, peaks }) => {
      await context.peaks.save(key, stream, window, peaks);
      return null;
    },
  };
}
