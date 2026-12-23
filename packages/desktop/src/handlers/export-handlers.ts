/**
 * The handlers of the export queue's channels (`export.*`), the render window's
 * (`exportWorker.*`) and the storage channels (`storage.*`). The requests are already validated
 * (see `validate-export.ts`); the queue does the work.
 */
import type { ExportQueue, StorageService } from '@ord/server';
import { OrdError } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import { isLocalPath } from '../validate/offered-paths.ts';
import type { OutputFolders } from '../files/output-folders.ts';
import { readQueueableJob } from '../validate/validate-export.ts';
import { checkThumbnailPng } from './thumbnail-handlers.ts';

/** A job the dispatcher accepted. */
function queueableJob(value: unknown) {
  const read = readQueueableJob(value);
  if ('error' in read) throw new OrdError('BAD_REQUEST', read.error);
  return read.job;
}

export interface ExportHandlerContext {
  exports: ExportQueue;
  storage: StorageService;
  /** Shows a file in the system's file manager. */
  showInFolder(file: string): void;
  /** Opens a video in the system's player; rejects when it cannot. */
  playVideo(file: string): Promise<void>;
  /** Shows a folder picker; resolves to the chosen folder, null when cancelled. */
  pickFolder(title: string): Promise<string | null>;
  /** The folders the user chose for videos (`dialog.pickOutputFolder`). */
  outputFolders: OutputFolders;
  refuseNewFolder?(): Promise<void>;
  /**
   * Whether the render window may be handed the next queued job (`exportWorker.next`); the
   * command line keeps the jobs the user left queued for the application. Always when absent.
   */
  allowsNextJob?(): boolean;
}

type ExportHandlerChannel =
  `export.${string}` | `exportWorker.${string}` | `storage.${string}` | 'dialog.pickOutputFolder';

export type ExportHandlers = {
  [C in Extract<keyof IpcHandlers, ExportHandlerChannel>]: IpcHandlers[C];
};

/** The bytes of a write: IPC may hand over an `ArrayBuffer` as it was sent or as a `Uint8Array`. */
function bytesOf(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

export function createExportHandlers(context: ExportHandlerContext): ExportHandlers {
  const { exports, storage, outputFolders } = context;
  /** Whether a job may write to `folder`: on this computer, or chosen by the user. */
  const usableFolder = async (folder: string) =>
    isLocalPath(folder) || (await outputFolders.has(folder));
  const videoOf = async (id: string): Promise<string> => {
    const file = await exports.outputPath(id);
    if (file === null) throw new OrdError('NOT_FOUND', 'The video is no longer there.');
    return file;
  };
  return {
    // The dispatcher has checked the job; it is read again here to get it as a typed job.
    'export.enqueue': async ({ job, youtube }) => {
      const queueable = queueableJob(job);
      const png = youtube?.files.png ? bytesOf(youtube.files.png) : null;
      if (png !== null) checkThumbnailPng(png);
      const { folder } = queueable.output;
      if (folder !== null && !(await usableFolder(folder))) {
        throw new OrdError(
          'BAD_REQUEST',
          'The folder for videos is on a network share and was not chosen in this version of the app; choose it again (Change… in the video settings, or Browse… here).',
        );
      }
      const beside = youtube ? { ...youtube, files: { ...youtube.files, png } } : null;
      return exports.enqueue(queueable, [], beside);
    },
    'dialog.pickOutputFolder': async ({ title }) => {
      const folder = await context.pickFolder(title);
      if (folder === null) return null;
      if (!(await outputFolders.has(folder))) await context.refuseNewFolder?.();
      await outputFolders.add(folder).catch((error: unknown) => {
        const newer = error instanceof OrdError && error.code === 'NEWER_VERSION';
        // Only a network share has to be on the list to be used.
        if (!newer || !isLocalPath(folder)) throw error;
      });
      return folder;
    },
    'export.checkOutputFolder': ({ folder }) => usableFolder(folder),
    'export.queue': async () => exports.read(),
    'export.cancel': ({ id }) => exports.cancel(id),
    'export.remove': ({ ids }) => exports.remove(ids),
    'export.move': ({ id, index }) => exports.move(id, index),
    'export.setPaused': ({ paused }) => exports.setPaused(paused),
    'export.showFile': async ({ id }) => {
      context.showInFolder(await videoOf(id));
      return null;
    },
    'export.playFile': async ({ id }) => {
      await context.playVideo(await videoOf(id));
      return null;
    },
    'storage.usage': () => storage.usage(),
    'storage.clear': ({ kind }) => storage.clear(kind),
    'exportWorker.next': async () => ((context.allowsNextJob?.() ?? true) ? exports.next() : null),
    'exportWorker.progress': async ({ id, progress }) => exports.progress(id, progress),
    'exportWorker.writeFile': async ({ id, position, data }) => {
      await exports.writeFile(id, position, bytesOf(data));
      return null;
    },
    'exportWorker.restartFile': async ({ id }) => {
      await exports.restartFile(id);
      return null;
    },
    'exportWorker.writeAudio': async ({ id, position, data }) => {
      await exports.writeAudio(id, position, bytesOf(data));
      return null;
    },
    'exportWorker.startFfmpeg': async ({ id, format, threads }) => {
      await exports.startFfmpeg(id, format, threads);
      return null;
    },
    'exportWorker.writeFrames': async ({ id, data, sentAt }) => {
      await exports.writeFrames(id, bytesOf(data), sentAt);
      return null;
    },
    'exportWorker.profile': async ({ id, render }) => {
      exports.setRenderProfile(id, render);
      return null;
    },
    'exportWorker.note': async ({ id, message }) => {
      exports.note(id, message);
      return null;
    },
    'exportWorker.finish': ({ id, warnings, peakLimited }) =>
      exports.finish(id, warnings, peakLimited),
    'exportWorker.fail': async ({ id, message }) => {
      await exports.fail(id, message);
      return null;
    },
  };
}
