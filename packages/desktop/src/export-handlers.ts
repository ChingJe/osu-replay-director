/**
 * The handlers of the export queue's channels (`export.*`), the render window's
 * (`exportWorker.*`) and the storage channels (`storage.*`). The requests are already validated
 * (see `validate-export.ts`); the queue does the work.
 */
import type { ExportQueue, StorageService } from '@ord/server';
import { OrdError } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';

export interface ExportHandlerContext {
  exports: ExportQueue;
  storage: StorageService;
  /** Shows a file in the system's file manager. */
  showInFolder(file: string): void;
  /**
   * Whether the render window may be handed the next queued job (`exportWorker.next`); the
   * command line keeps the jobs the user left queued for the application. Always when absent.
   */
  allowsNextJob?(): boolean;
}

type ExportHandlerChannel = `export.${string}` | `exportWorker.${string}` | `storage.${string}`;

export type ExportHandlers = {
  [C in Extract<keyof IpcHandlers, ExportHandlerChannel>]: IpcHandlers[C];
};

/** The bytes of a write: IPC may hand over an `ArrayBuffer` as it was sent or as a `Uint8Array`. */
function bytesOf(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

export function createExportHandlers(context: ExportHandlerContext): ExportHandlers {
  const { exports, storage } = context;
  return {
    'export.enqueue': ({ job }) => exports.enqueue(job),
    'export.queue': async () => exports.state(),
    'export.cancel': ({ id }) => exports.cancel(id),
    'export.remove': ({ ids }) => exports.remove(ids),
    'export.move': ({ id, index }) => exports.move(id, index),
    'export.setPaused': ({ paused }) => exports.setPaused(paused),
    'export.showFile': async ({ id }) => {
      const file = await exports.outputPath(id);
      if (file === null) throw new OrdError('NOT_FOUND', 'The video is no longer there.');
      context.showInFolder(file);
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
    'exportWorker.writeAudio': async ({ id, position, data }) => {
      await exports.writeAudio(id, position, bytesOf(data));
      return null;
    },
    'exportWorker.startFfmpeg': async ({ id, format }) => {
      await exports.startFfmpeg(id, format);
      return null;
    },
    'exportWorker.writeFrames': async ({ id, data }) => {
      await exports.writeFrames(id, bytesOf(data));
      return null;
    },
    'exportWorker.finish': ({ id }) => exports.finish(id),
    'exportWorker.fail': async ({ id, message }) => {
      await exports.fail(id, message);
      return null;
    },
  };
}
