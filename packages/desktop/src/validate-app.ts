/** Request checks of the app and its window (the `app.*` and `window.*` channels of `IpcContract`). */
import type { IpcChannel } from '@ord/core';
import { hasExactKeys, isEmptyRequest } from './request-shapes.ts';

/** `{ on }` with a boolean. */
function isFullScreenRequest(value: unknown): boolean {
  return hasExactKeys(value, ['on']) && typeof value.on === 'boolean';
}

type AppChannel = Extract<IpcChannel, 'app.info' | `window.${string}`>;

export const APP_VALIDATORS: { readonly [C in AppChannel]: (request: unknown) => boolean } = {
  'app.info': isEmptyRequest,
  'window.isFullScreen': isEmptyRequest,
  'window.setFullScreen': isFullScreenRequest,
  'window.closeAnswer': (value) =>
    hasExactKeys(value, ['answer']) &&
    (value.answer === 'ready' ||
      value.answer === 'close' ||
      value.answer === 'asking' ||
      value.answer === 'stay'),
};
