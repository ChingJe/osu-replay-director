/**
 * Routes `window.ord.invoke` calls to their handlers. The renderer is not
 * trusted: the channel must be one of the contract's channels and the request
 * must have exactly the expected shape, otherwise the call fails with
 * `INVALID_CALL` without reaching any handler.
 */
import { isIpcChannel } from '@ord/core';
import type { IpcChannel, IpcError, IpcRequest, IpcResponse, IpcResult } from '@ord/core';
import { toIpcError } from '@ord/server';
import { APP_VALIDATORS } from '../validate/validate-app.ts';
import { ASSET_VALIDATORS } from '../validate/validate-assets.ts';
import { EXPORT_VALIDATORS } from '../validate/validate-export.ts';
import { LAYOUT_PRESET_VALIDATORS } from '../validate/validate-layout-presets.ts';
import { STYLE_FOLDER_VALIDATORS } from '../validate/validate-style-folders.ts';
import { STYLE_PACK_VALIDATORS } from '../validate/validate-style-packs.ts';
import { LIBRARY_VALIDATORS } from '../validate/validate-library.ts';
import { MEDIA_VALIDATORS } from '../validate/validate-media.ts';
import { OSU_API_VALIDATORS } from '../validate/validate-osu-api.ts';
import { PERFORMANCE_VALIDATORS } from '../validate/validate-performance.ts';
import { PROJECT_VALIDATORS } from '../validate/validate-projects.ts';
import { SETTINGS_VALIDATORS } from '../validate/validate-settings.ts';
import { THUMBNAIL_VALIDATORS } from '../validate/validate-thumbnail.ts';
import { UPDATE_VALIDATORS } from '../validate/validate-updates.ts';

export type IpcHandlers = {
  [C in IpcChannel]: (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
};

const VALIDATORS: { readonly [C in IpcChannel]: (request: unknown) => boolean } = {
  ...APP_VALIDATORS,
  ...LIBRARY_VALIDATORS,
  ...PERFORMANCE_VALIDATORS,
  ...EXPORT_VALIDATORS,
  ...OSU_API_VALIDATORS,
  ...LAYOUT_PRESET_VALIDATORS,
  ...STYLE_PACK_VALIDATORS,
  ...STYLE_FOLDER_VALIDATORS,
  ...PROJECT_VALIDATORS,
  ...ASSET_VALIDATORS,
  ...MEDIA_VALIDATORS,
  ...SETTINGS_VALIDATORS,
  ...THUMBNAIL_VALIDATORS,
  ...UPDATE_VALIDATORS,
};

/** True when `request` has the shape `channel` expects. */
export function isValidRequest(channel: IpcChannel, request: unknown): boolean {
  return VALIDATORS[channel](request);
}

export type Dispatch = (channel: unknown, request: unknown) => Promise<IpcResult<unknown>>;

type FailureListener = (channel: IpcChannel, error: IpcError, cause: unknown) => void;

/** Logs the failed requests, but those the user cancelled. */
export function failureLogger(log: {
  write(level: 'warn', message: string, cause: unknown): void;
}): FailureListener {
  return (channel, error, cause) => {
    if (error.code === 'CANCELLED') return;
    log.write('warn', `Request ${channel} failed (${error.code}): ${error.message}`, cause);
  };
}

/**
 * Creates the dispatcher. Handlers may throw; an `OrdError` becomes its
 * error code, anything else a generic `INTERNAL` error (and is passed to
 * `onUnexpectedError` for logging).
 */
export function createDispatcher(
  handlers: IpcHandlers,
  onUnexpectedError: (error: unknown) => void = () => {},
  onFailed: FailureListener = () => {},
): Dispatch {
  return async (channel, request) => {
    if (!isIpcChannel(channel)) {
      return { ok: false, error: { code: 'INVALID_CALL', message: 'Unknown channel.' } };
    }
    if (!isValidRequest(channel, request)) {
      return {
        ok: false,
        error: { code: 'INVALID_CALL', message: `Invalid request for ${channel}.` },
      };
    }
    try {
      const handler = handlers[channel] as (request: unknown) => Promise<unknown>;
      return { ok: true, value: await handler(request) };
    } catch (error) {
      const ipcError = toIpcError(error);
      if (ipcError.code === 'INTERNAL') onUnexpectedError(error);
      onFailed(channel, ipcError, error instanceof Error ? error.cause : undefined);
      return { ok: false, error: ipcError };
    }
  };
}
