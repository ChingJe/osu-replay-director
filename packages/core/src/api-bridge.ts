/**
 * The `window.ord` bridge the preload script exposes to the renderer, over the
 * channels and events of `api.ts`.
 */

import type { DroppedFile } from './api-library.ts';
import type { MediaJudgePrefs } from './api-media.ts';
import type { MediaInspection } from './media/inspection.ts';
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

/**
 * The channels that take the paths of dropped files. Only the preload calls them, with the paths
 * it reads from the `File`s itself (see `OrdBridge.dropFiles`); `invoke` refuses them, so the
 * page cannot name any other path.
 */
export const DROP_CHANNELS = [
  'library.dropFiles',
  'media.dropFiles',
  'layoutPresets.dropFile',
  'projects.dropFile',
] as const satisfies readonly IpcChannel[];

/** The object the preload script exposes to the renderer as `window.ord`. */
export interface OrdBridge {
  /** Calls a channel; one of {@link DROP_CHANNELS} fails with BAD_REQUEST. */
  invoke<C extends IpcChannel>(
    channel: C,
    request: IpcRequest<C>,
  ): Promise<IpcResult<IpcResponse<C>>>;
  /**
   * `library.dropFiles` for files dropped into the window: the preload reads their paths
   * (Electron's `webUtils.getPathForFile`) and leaves out those that do not come from the file
   * system (a `File` the page made has none). Nothing is sent when none is left.
   */
  dropFiles(files: readonly DomFile[]): Promise<IpcResult<DroppedFile[]>>;
  /**
   * `media.dropFiles` for pictures, videos, sounds (and any other file) dropped into the studio,
   * by the paths the preload reads as `dropFiles` does: what importing each would do, judged with
   * `prefs`. Nothing is sent when no file has a path.
   */
  dropMediaFiles(
    files: readonly DomFile[],
    prefs: MediaJudgePrefs,
  ): Promise<IpcResult<MediaInspection[]>>;
  /**
   * `layoutPresets.dropFile` for a `.ordlayout` file dropped into the window, by the path the preload
   * reads from it; BAD_REQUEST when it does not come from the file system.
   */
  dropLayoutPresetFile(file: DomFile): Promise<IpcResult<string>>;
  /** `projects.dropFile` for a `.ordproject` file dropped into the window, as `dropLayoutPresetFile`. */
  dropProjectFile(file: DomFile): Promise<IpcResult<string>>;
  /**
   * Calls `listener` whenever the main process sends `event`, until the
   * returned function is called. Throws for an unknown event name.
   */
  on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
}
