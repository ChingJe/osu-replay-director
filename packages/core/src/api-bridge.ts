/**
 * The `window.ord` bridge the preload script exposes to the renderer, over the
 * channels and events of `api.ts`.
 */

import type {
  IpcChannel,
  IpcEventName,
  IpcEvents,
  IpcRequest,
  IpcResponse,
  IpcResult,
} from './api.ts';

/**
 * Structural stand-in for the DOM `File` type, so this module compiles without
 * DOM typings. Any real `File` satisfies it; the preload passes it on to
 * Electron's `webUtils.getPathForFile`, which only accepts real `File` objects.
 */
export interface DomFile {
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly lastModified: number;
}

/** The object the preload script exposes to the renderer as `window.ord`. */
export interface OrdBridge {
  invoke<C extends IpcChannel>(
    channel: C,
    request: IpcRequest<C>,
  ): Promise<IpcResult<IpcResponse<C>>>;
  /**
   * Local path of a `File` dropped into the window (Electron's
   * `webUtils.getPathForFile`); an empty string for files that do not come
   * from the file system.
   */
  pathForFile(file: DomFile): string;
  /**
   * Calls `listener` whenever the main process sends `event`, until the
   * returned function is called. Throws for an unknown event name.
   */
  on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
}
