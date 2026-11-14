/** Calls into the main process through the `window.ord` bridge of the preload script. */

import type {
  ApiErrorCode,
  DroppedFile,
  IpcChannel,
  IpcEventName,
  IpcEvents,
  IpcRequest,
  IpcResponse,
  IpcResult,
  LibraryKind,
  MediaInspection,
  MediaJudgePrefs,
  OrdBridge,
} from '@ord/core';

/** A failed call. `code` is null when the failure did not come from the main process. */
export class IpcCallError extends Error {
  readonly code: ApiErrorCode | null;

  constructor(code: ApiErrorCode | null, message: string) {
    super(message);
    this.name = 'IpcCallError';
    this.code = code;
  }
}

export function bridge(): OrdBridge {
  if (!window.ord) {
    throw new IpcCallError(null, 'window.ord is missing: open this page inside the desktop app.');
  }
  return window.ord;
}

/** Calls a channel and returns its value; throws an {@link IpcCallError} when it fails. */
export async function call<C extends IpcChannel>(
  channel: C,
  request: IpcRequest<C>,
): Promise<IpcResponse<C>> {
  return resultValue(await bridge().invoke(channel, request));
}

/** The value of `result`; throws an {@link IpcCallError} when the call failed. */
function resultValue<T>(result: IpcResult<T>): T {
  if (!result.ok) throw new IpcCallError(result.error.code, result.error.message);
  return result.value;
}

/** What importing each file dropped on the page would do, or why not (`OrdBridge.dropMediaFiles`). */
export async function dropMediaFiles(
  files: readonly File[],
  prefs: MediaJudgePrefs,
): Promise<MediaInspection[]> {
  return resultValue(await bridge().dropMediaFiles(files, prefs));
}

/** Tokens for files dropped on the page, or why each is refused (`OrdBridge.dropFiles`). */
export async function dropFiles(files: readonly File[]): Promise<DroppedFile[]> {
  return resultValue(await bridge().dropFiles(files));
}

/** A token for a `.ordlayout` file dropped on the page (`OrdBridge.dropLayoutPresetFile`). */
export async function dropLayoutPresetFile(file: File): Promise<string> {
  return resultValue(await bridge().dropLayoutPresetFile(file));
}

/** A token for a `.ordproject` file dropped on the page (`OrdBridge.dropProjectFile`). */
export async function dropProjectFile(file: File): Promise<string> {
  return resultValue(await bridge().dropProjectFile(file));
}

/**
 * Calls `onChange` with the kinds of lists that changed whenever the main
 * process announces `library.changed`; returns the function that stops
 * listening. Without a bridge (a plain browser) nothing is ever announced.
 */
export function onLibraryChanged(
  ord: Pick<OrdBridge, 'on'> | undefined,
  onChange: (kinds: readonly LibraryKind[]) => void,
): () => void {
  return ord?.on('library.changed', ({ kinds }) => onChange(kinds)) ?? (() => {});
}

/**
 * Calls `listener` whenever the main process sends `event`; returns the
 * function that stops listening. Without a bridge nothing is ever sent.
 */
export function onEvent<E extends IpcEventName>(
  ord: Pick<OrdBridge, 'on'> | undefined,
  event: E,
  listener: (payload: IpcEvents[E]) => void,
): () => void {
  return ord?.on(event, listener) ?? (() => {});
}
