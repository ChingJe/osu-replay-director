/** Request checks of the app and its window (the `app.*` and `window.*` channels of `IpcContract`). */
import { isPlainObject, isWindowBackground } from '@ord/core';
import type { IpcChannel } from '@ord/core';
import { hasExactKeys, isBytes, isEmptyRequest } from './request-shapes.ts';

/** `{ color }` or `{ color, text }`: `#rrggbb` colours. */
function isLook(value: unknown): boolean {
  return (
    (hasExactKeys(value, ['color']) && isWindowBackground(value.color)) ||
    (hasExactKeys(value, ['color', 'text']) &&
      isWindowBackground(value.color) &&
      isWindowBackground(value.text))
  );
}

/** A look, with both looks of the System mode (`dark` and `light`) when given. */
function isBackgroundRequest(value: unknown): boolean {
  if (isLook(value)) return true;
  if (!isPlainObject(value) || !Object.hasOwn(value, 'system')) return false;
  const { system, ...look } = value;
  return (
    isLook(look) &&
    hasExactKeys(system, ['dark', 'light']) &&
    isLook(system.dark) &&
    isLook(system.light)
  );
}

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

/** The most files of an audio capture, and the most bytes of all of them together. */
const MAX_CAPTURE_FILES = 16;
const MAX_CAPTURE_BYTES = 128 * 1024 * 1024;
/** A file name of a capture: a plain name with one of the extensions it writes. */
const CAPTURE_FILE_NAME = /^[A-Za-z0-9_-]{1,64}\.(wav|json|txt)$/;
/** Names Windows keeps for devices, whatever extension they have. */
const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function isCaptureRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['files']) || !Array.isArray(value.files)) return false;
  const files: unknown[] = value.files;
  if (files.length < 1 || files.length > MAX_CAPTURE_FILES) return false;
  const names = new Set<string>();
  let bytes = 0;
  for (const file of files) {
    if (!hasExactKeys(file, ['name', 'data'])) return false;
    const { name, data } = file;
    if (typeof name !== 'string' || !CAPTURE_FILE_NAME.test(name)) return false;
    if (RESERVED_NAME.test(name.slice(0, name.lastIndexOf('.')))) return false;
    // Two files of one name (or of names a case-insensitive file system takes for one) would overwrite each other.
    if (names.has(name.toLowerCase())) return false;
    names.add(name.toLowerCase());
    if (!isBytes(data, MAX_CAPTURE_BYTES)) return false;
    bytes += data instanceof ArrayBuffer ? data.byteLength : data.length;
  }
  return bytes <= MAX_CAPTURE_BYTES;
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
  'window.setBackground': isBackgroundRequest,
  'window.closeAnswer': (value) =>
    hasExactKeys(value, ['answer']) &&
    (value.answer === 'ready' ||
      value.answer === 'close' ||
      value.answer === 'asking' ||
      value.answer === 'shown' ||
      value.answer === 'stay'),
};
