/** Request checks of the app and its window (the `app.*` and `window.*` channels of `IpcContract`). */
import type { IpcChannel } from '@ord/core';
import { hasExactKeys, isEmptyRequest } from './request-shapes.ts';

/** `{ on }` with a boolean. */
function isFullScreenRequest(value: unknown): boolean {
  return hasExactKeys(value, ['on']) && typeof value.on === 'boolean';
}

/** The longest message and detail of a log entry the page may send, characters (the main process cuts the entry again). */
const MAX_LOG_TEXT = 20_000;

function isLogRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['level', 'message', 'detail']) &&
    (value.level === 'warn' || value.level === 'error') &&
    typeof value.message === 'string' &&
    value.message.length <= MAX_LOG_TEXT &&
    (value.detail === null ||
      (typeof value.detail === 'string' && value.detail.length <= MAX_LOG_TEXT))
  );
}

type AppChannel = Extract<IpcChannel, 'app.info' | 'app.log' | `window.${string}`>;

export const APP_VALIDATORS: { readonly [C in AppChannel]: (request: unknown) => boolean } = {
  'app.info': isEmptyRequest,
  'app.log': isLogRequest,
  'window.isFullScreen': isEmptyRequest,
  'window.setFullScreen': isFullScreenRequest,
  'window.closeAnswer': (value) =>
    hasExactKeys(value, ['answer']) &&
    (value.answer === 'ready' ||
      value.answer === 'close' ||
      value.answer === 'asking' ||
      value.answer === 'stay'),
};
