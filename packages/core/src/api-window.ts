/**
 * The app's window over IPC: the `window.*` channels and events of `IpcContract` (see
 * `api.ts`). Full screen is the window's alone: F11 (handled by the main process before the
 * page sees it) and the player's fullscreen button change the same state, and the page follows
 * it through `window.fullScreenChanged`.
 */

import type { EmptyRequest } from './api.ts';
import type { ExportQueueState } from './api-export.ts';

/** What a window background colour looks like: `#rrggbb`, any case. */
const WINDOW_BACKGROUND = /^#[0-9a-fA-F]{6}$/;

/** Whether `value` is a colour the window's background can be set to (`#rrggbb`). */
export function isWindowBackground(value: unknown): value is string {
  return typeof value === 'string' && WINDOW_BACKGROUND.test(value);
}

/** The colours of one look of the page: its background and, when it is not the default one, the text colour on it (`#rrggbb`). */
export interface WindowLook {
  color: string;
  text?: string;
}

export interface RunningWork {
  exports: ExportQueueState;
  /** The import jobs waiting or under way. */
  imports: number;
}

export interface WindowChannels {
  /** Whether the app's window is full screen (F11, or the player's fullscreen button). */
  'window.isFullScreen': { request: EmptyRequest; response: boolean };
  /**
   * Puts the app's window in full screen or takes it out, as F11 does. Answers once asked; the
   * change itself is announced by `window.fullScreenChanged` (it can take a moment, and F11
   * changes it too).
   */
  'window.setFullScreen': { request: { on: boolean }; response: null };
  /**
   * The page's background colour (`#rrggbb`) under the theme and mode in use, and the colour of
   * the text on it (`text`, also `#rrggbb`; the loading page's own grey when left out). The main
   * process keeps them for the next start, whose window and loading page show them before the
   * page has read its settings, and sets the open window's background to the colour. Under the
   * System mode the page also gives both looks (`system`): the next start shows the one that
   * matches the system's setting then, which may have changed while the app was closed.
   */
  'window.setBackground': {
    request: { color: string; text?: string; system?: { dark: WindowLook; light: WindowLook } };
    response: null;
  };
  /**
   * The page's answer to `window.closeRequested` (or, with `ready`, that it listens for it, which
   * it says each time it loads: before that the window closes without asking): `close` (what it holds is written, or the user
   * chose to quit anyway), `asking` (it is about to ask the user), `shown` (the question is on the
   * screen: the window waits for the user, however long) or `stay` (the
   * user chose to keep the window open).
   */
  'window.closeAnswer': {
    request: { answer: 'ready' | 'close' | 'asking' | 'shown' | 'stay' };
    response: null;
  };
  /** What closing the window would end: the user's own work, also while the page practises. */
  'window.runningWork': { request: EmptyRequest; response: RunningWork };
}

/** The names of {@link WindowChannels}; `IPC_CHANNELS` includes them. */
export const WINDOW_IPC_CHANNELS = [
  'window.isFullScreen',
  'window.setFullScreen',
  'window.setBackground',
  'window.closeAnswer',
  'window.runningWork',
] as const satisfies readonly (keyof WindowChannels)[];

/** The `window.*` events; part of `IpcEvents`. */
export interface WindowEvents {
  /** The app's window went into full screen (`on`) or out of it, by F11 or `window.setFullScreen`. */
  'window.fullScreenChanged': { on: boolean };
  /**
   * The window is being closed: the page writes what it still holds and answers with
   * `window.closeAnswer`.
   */
  'window.closeRequested': Record<string, never>;
}
