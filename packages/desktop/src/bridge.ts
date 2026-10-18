/**
 * Builds the `window.ord` object (see `OrdBridge` in `@ord/core`) on top of
 * Electron's `ipcRenderer`. The page only ever sees these functions: never
 * `ipcRenderer` itself, and never Electron's event objects, which would give
 * it a way to send arbitrary IPC messages.
 */
import { isIpcEventName } from '@ord/core';
import type { DomFile, IpcEventName, IpcEvents, OrdBridge } from '@ord/core';
import { EVENT_CHANNEL, INVOKE_CHANNEL } from './shared.ts';

type IpcListener = (event: unknown, ...args: unknown[]) => void;

/** The parts of Electron's `ipcRenderer` the bridge uses. */
export interface RendererIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: IpcListener): unknown;
  removeListener(channel: string, listener: IpcListener): unknown;
}

export function createBridge(ipc: RendererIpc, pathForFile: (file: DomFile) => string): OrdBridge {
  return {
    invoke: (channel, request) =>
      ipc.invoke(INVOKE_CHANNEL, channel, request) as ReturnType<OrdBridge['invoke']>,
    pathForFile,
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
