/**
 * Builds the `window.ord` object (see `OrdBridge` in `@ord/core`) on top of
 * Electron's `ipcRenderer`. The page only ever sees these functions: never
 * `ipcRenderer` itself, and never Electron's event objects, which would give
 * it a way to send arbitrary IPC messages.
 */
import { DROP_CHANNELS, isIpcEventName } from '@ord/core';
import type { DomFile, IpcEventName, IpcEvents, IpcResult, OrdBridge } from '@ord/core';
import { DROP_CHANNEL, EVENT_CHANNEL, INVOKE_CHANNEL } from './shared.ts';

type IpcListener = (event: unknown, ...args: unknown[]) => void;

/** The parts of Electron's `ipcRenderer` the bridge uses. */
export interface RendererIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: IpcListener): unknown;
  removeListener(channel: string, listener: IpcListener): unknown;
}

const DROP_ONLY: ReadonlySet<unknown> = new Set(DROP_CHANNELS);

function badRequest(message: string): Promise<IpcResult<never>> {
  return Promise.resolve({ ok: false, error: { code: 'BAD_REQUEST', message } });
}

/**
 * Builds the bridge. `pathForFile` is Electron's `webUtils.getPathForFile`: the path of a `File`
 * from the file system, an empty string for any other (it throws for what is not a `File`).
 */
export function createBridge(ipc: RendererIpc, pathForFile: (file: DomFile) => string): OrdBridge {
  const pathOf = (file: DomFile): string => {
    try {
      return pathForFile(file);
    } catch {
      return '';
    }
  };
  return {
    invoke: (channel, request) =>
      // Paths of dropped files come only from the `drop…` functions below.
      DROP_ONLY.has(channel)
        ? badRequest(`${channel} is only called for dropped files.`)
        : (ipc.invoke(INVOKE_CHANNEL, channel, request) as ReturnType<OrdBridge['invoke']>),
    dropFiles(files) {
      if (!Array.isArray(files)) return badRequest('The dropped files must be a list.');
      const paths = files.map(pathOf).filter((path) => path !== '');
      if (paths.length === 0) return Promise.resolve({ ok: true, value: [] });
      return ipc.invoke(DROP_CHANNEL, 'library.dropFiles', { paths }) as ReturnType<
        OrdBridge['dropFiles']
      >;
    },
    dropMediaFiles(files, prefs) {
      if (!Array.isArray(files)) return badRequest('The dropped files must be a list.');
      const paths = files.map(pathOf).filter((path) => path !== '');
      if (paths.length === 0) return Promise.resolve({ ok: true, value: [] });
      return ipc.invoke(DROP_CHANNEL, 'media.dropFiles', { paths, prefs }) as ReturnType<
        OrdBridge['dropMediaFiles']
      >;
    },
    dropLayoutPresetFile(file) {
      const path = pathOf(file);
      if (path === '') return badRequest('That file is not on this computer.');
      return ipc.invoke(DROP_CHANNEL, 'layoutPresets.dropFile', { path }) as ReturnType<
        OrdBridge['dropLayoutPresetFile']
      >;
    },
    dropProjectFile(file) {
      const path = pathOf(file);
      if (path === '') return badRequest('That file is not on this computer.');
      return ipc.invoke(DROP_CHANNEL, 'projects.dropFile', { path }) as ReturnType<
        OrdBridge['dropProjectFile']
      >;
    },
    on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void {
      // The page is not trusted to pass what the types say.
      if (!isIpcEventName(event)) throw new TypeError('Unknown event.');
      if (typeof listener !== 'function') throw new TypeError('The listener must be a function.');
      const forward: IpcListener = (_event, name, payload) => {
        if (name !== event) return;
        // Electron calls the listeners of a channel in a row: one that throws
        // must not keep the event from the others.
        try {
          listener(payload as IpcEvents[E]);
        } catch (error) {
          console.error(`A listener of ${event} failed:`, error);
        }
      };
      ipc.on(EVENT_CHANNEL, forward);
      return () => {
        ipc.removeListener(EVENT_CHANNEL, forward);
      };
    },
  };
}
