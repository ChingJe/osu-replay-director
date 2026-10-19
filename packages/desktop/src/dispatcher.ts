/**
 * Routes `window.ord.invoke` calls to their handlers. The renderer is not
 * trusted: the channel must be one of the contract's channels and the request
 * must have exactly the expected shape, otherwise the call fails with
 * `BAD_REQUEST` without reaching any handler.
 */
import { isIpcChannel, isMd5Hex, parseLibraryId } from '@ord/core';
import type { IpcChannel, IpcRequest, IpcResponse, IpcResult } from '@ord/core';
import { toIpcError } from '@ord/server';

export type IpcHandlers = {
  [C in IpcChannel]: (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
};

/** Longest id accepted in a request; real ids are far shorter. */
const MAX_ID_LENGTH = 512;
/** Most paths accepted in one import request. */
const MAX_IMPORT_PATHS = 1000;
/** Longest path accepted in an import request. */
const MAX_PATH_LENGTH = 32_767;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A plain object whose own keys are exactly `keys`. */
function hasExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isEmptyRequest(value: unknown): boolean {
  return hasExactKeys(value, []);
}

/** `{ id }` with a library id (`<source>:<id>`, a known source). */
function isIdRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['id']) &&
    typeof value.id === 'string' &&
    value.id.length <= MAX_ID_LENGTH &&
    parseLibraryId(value.id) !== null
  );
}

/** `{}` or `{ beatmapMd5 }` with an MD5 in lower-case hex. */
function isListReplaysRequest(value: unknown): boolean {
  if (hasExactKeys(value, [])) return true;
  return hasExactKeys(value, ['beatmapMd5']) && isMd5Hex(value.beatmapMd5);
}

function isPathsRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['paths'])) return false;
  const { paths } = value;
  return (
    Array.isArray(paths) &&
    paths.length <= MAX_IMPORT_PATHS &&
    paths.every(
      (p) =>
        typeof p === 'string' && p.length > 0 && p.length <= MAX_PATH_LENGTH && !p.includes('\0'),
    )
  );
}

const VALIDATORS: { readonly [C in IpcChannel]: (request: unknown) => boolean } = {
  'app.info': isEmptyRequest,
  'library.listBeatmapSets': isEmptyRequest,
  'library.listSkins': isEmptyRequest,
  'library.beatmapSetManifest': isIdRequest,
  'library.skinManifest': isIdRequest,
  'library.listReplays': isListReplaysRequest,
  'library.import': isPathsRequest,
  'dialog.openImportFiles': isEmptyRequest,
};

/** True when `request` has the shape `channel` expects. */
export function isValidRequest(channel: IpcChannel, request: unknown): boolean {
  return VALIDATORS[channel](request);
}

export type Dispatch = (channel: unknown, request: unknown) => Promise<IpcResult<unknown>>;

/**
 * Creates the dispatcher. Handlers may throw; an `OrdError` becomes its
 * error code, anything else a generic `INTERNAL` error (and is passed to
 * `onUnexpectedError` for logging).
 */
export function createDispatcher(
  handlers: IpcHandlers,
  onUnexpectedError: (error: unknown) => void = () => {},
): Dispatch {
  return async (channel, request) => {
    if (!isIpcChannel(channel)) {
      return { ok: false, error: { code: 'BAD_REQUEST', message: 'Unknown channel.' } };
    }
    if (!isValidRequest(channel, request)) {
      return {
        ok: false,
        error: { code: 'BAD_REQUEST', message: `Invalid request for ${channel}.` },
      };
    }
    try {
      const handler = handlers[channel] as (request: unknown) => Promise<unknown>;
      return { ok: true, value: await handler(request) };
    } catch (error) {
      const ipcError = toIpcError(error);
      if (ipcError.code === 'INTERNAL') onUnexpectedError(error);
      return { ok: false, error: ipcError };
    }
  };
}
