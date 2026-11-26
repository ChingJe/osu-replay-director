/** Request checks of the app and its window (the `app.*` and `window.*` channels of `IpcContract`). */
import type { IpcChannel } from '@ord/core';
import { hasExactKeys, isBytes, isEmptyRequest } from './request-shapes.ts';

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

/** The most files, and the most bytes of one, of an audio capture. */
export const MAX_CAPTURE_FILES = 16;
export const MAX_CAPTURE_FILE_BYTES = 64 * 1024 * 1024;
/** A file name of a capture: letters, digits, dots, dashes and underscores, not starting with a dot. */
export const CAPTURE_FILE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;

function isCaptureRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['files']) || !Array.isArray(value.files)) return false;
  const files: unknown[] = value.files;
  return (
    files.length >= 1 &&
    files.length <= MAX_CAPTURE_FILES &&
    files.every(
      (file) =>
        hasExactKeys(file, ['name', 'data']) &&
        typeof file.name === 'string' &&
        CAPTURE_FILE_NAME.test(file.name) &&
        isBytes(file.data, MAX_CAPTURE_FILE_BYTES),
    )
  );
}

type AppChannel = Extract<
  IpcChannel,
  'app.info' | 'app.log' | 'app.saveCapture' | `window.${string}`
>;

export const APP_VALIDATORS: { readonly [C in AppChannel]: (request: unknown) => boolean } = {
  'app.info': isEmptyRequest,
  'app.log': isLogRequest,
  'app.saveCapture': isCaptureRequest,
  'window.isFullScreen': isEmptyRequest,
  'window.setFullScreen': isFullScreenRequest,
  'window.closeAnswer': (value) =>
    hasExactKeys(value, ['answer']) &&
    (value.answer === 'ready' ||
      value.answer === 'close' ||
      value.answer === 'asking' ||
      value.answer === 'stay'),
};
